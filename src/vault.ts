import { mkdir, readFile, readdir, rename, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Somewhere to keep small pieces of text under a name. */
export interface Vault {
  /** Throws if the vault cannot be reached, which is not the same as finding nothing. */
  get(key: string): Promise<string | null>;
  /**
   * With onlyIfNew, returns false when the name is already taken.
   * The time to keep it runs from `since`, or from now.
   */
  set(key: string, value: string, onlyIfNew?: boolean, since?: number): Promise<boolean>;
  delete(key: string): Promise<void>;
  /** Clears out anything too old to keep. */
  purge(now?: number): Promise<void>;
}

const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

/** One file each. Free hosts wipe their disks on every restart, so this suits a computer of your own. */
export class FileVault implements Vault {
  #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  async get(key: string, now = Date.now()): Promise<string | null> {
    try {
      if (now - (await stat(this.#path(key))).mtimeMs > KEEP_MS) return null;
      return await readFile(this.#path(key), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async set(key: string, value: string, onlyIfNew = false, since?: number): Promise<boolean> {
    await mkdir(this.#dir, { recursive: true });
    const path = this.#path(key);
    if (!onlyIfNew) {
      await writeFile(`${path}.tmp`, value);
      if (since) await utimes(`${path}.tmp`, new Date(since), new Date(since));
      await rename(`${path}.tmp`, path);
      return true;
    }
    try {
      await writeFile(path, value, { flag: "wx" });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await unlink(this.#path(key)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }

  async purge(now = Date.now()): Promise<void> {
    for (const file of await readdir(this.#dir).catch(() => [])) {
      const path = join(this.#dir, file);
      const info = await stat(path).catch(() => null);
      if (info && now - info.mtimeMs > KEEP_MS) await unlink(path).catch(() => {});
    }
  }

  #path(key: string): string {
    return join(this.#dir, `${key}.json`);
  }
}

export type Database = { url: string; token: string; timeoutMs?: number; retryMs?: number };

/** Reads the two values that Upstash calls UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN. */
export function chooseDatabase(env: NodeJS.ProcessEnv = process.env): Database | null {
  // People often paste these with the quotation marks still on.
  const tidy = (value = "") => value.trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");
  const url = tidy(env.UPSTASH_REDIS_REST_URL);
  const token = tidy(env.UPSTASH_REDIS_REST_TOKEN);
  if (!url && !token) return null;
  if (!url || !token) throw new Error("Set both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN, or neither.");
  if (!url.startsWith("https://")) throw new Error("UPSTASH_REDIS_REST_URL should start with https://");
  return { url, token };
}

/**
 * Keeps everything in a Redis database reached over HTTPS. A database that is
 * down must never spoil a trial, so changes it misses wait here and are sent
 * again until they arrive.
 */
export class RedisVault implements Vault {
  #db: Database;
  #prefix: string;
  /** Changes the database has not confirmed. Null means deleted. */
  #waiting = new Map<string, { value: string | null; since?: number }>();
  #sending = new Map<string, Promise<void>>();
  #timer: NodeJS.Timeout | undefined;

  constructor(db: Database, prefix: string) {
    this.#db = db;
    this.#prefix = prefix;
  }

  async get(key: string): Promise<string | null> {
    const waiting = this.#waiting.get(key);
    if (waiting) return waiting.value;
    const result = await this.#command("GET", this.#prefix + key);
    return typeof result === "string" ? result : null;
  }

  async set(key: string, value: string, onlyIfNew = false, since?: number): Promise<boolean> {
    if (!onlyIfNew) {
      await this.#change(key, value, since);
      return true;
    }
    if (this.#waiting.has(key)) return false;
    try {
      return (await this.#command(...this.#setting(key, value), "NX")) === "OK";
    } catch (error) {
      this.#postpone(error);
      this.#waiting.set(key, { value });
      return true;
    }
  }

  async delete(key: string): Promise<void> {
    await this.#change(key, null);
  }

  /** The database forgets old entries by itself. */
  async purge(): Promise<void> {}

  /** Sends whatever is still waiting. True if nothing is left. */
  async flush(): Promise<boolean> {
    await Promise.all([...this.#waiting.keys()].map((key) => this.#send(key)));
    return this.#waiting.size === 0;
  }

  async #change(key: string, value: string | null, since?: number): Promise<void> {
    this.#waiting.set(key, { value, since });
    await this.#send(key);
  }

  /** One request at a time for each name, so that changes land in order. */
  #send(key: string): Promise<void> {
    const busy = this.#sending.get(key);
    if (busy) return busy;
    if (!this.#waiting.has(key)) return Promise.resolve();
    const sending = this.#drain(key);
    this.#sending.set(key, sending);
    return sending;
  }

  async #drain(key: string): Promise<void> {
    for (let change = this.#waiting.get(key); change; change = this.#waiting.get(key)) {
      try {
        await (change.value === null
          ? this.#command("DEL", this.#prefix + key)
          : this.#command(...this.#setting(key, change.value, change.since)));
      } catch (error) {
        this.#sending.delete(key);
        return this.#postpone(error);
      }
      if (this.#waiting.get(key) === change) this.#waiting.delete(key);
    }
    // Before anything else can run, or a change made just now would find nobody to send it.
    this.#sending.delete(key);
  }

  #postpone(error: unknown): void {
    console.error("The database missed a change, and will be sent it again:", error instanceof Error ? error.message : error);
    this.#schedule();
  }

  #schedule(): void {
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      void this.flush();
    }, this.#db.retryMs ?? 10_000).unref();
  }

  #setting(key: string, value: string, since = Date.now()): string[] {
    const left = Math.max(1, Math.ceil((since + KEEP_MS - Date.now()) / 1000));
    return ["SET", this.#prefix + key, value, "EX", String(Math.min(left, KEEP_MS / 1000))];
  }

  async #command(...command: string[]): Promise<unknown> {
    const response = await fetch(this.#db.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.#db.token}`, "content-type": "application/json" },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(this.#db.timeoutMs ?? 2_500),
    });
    const body = (await response.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!response.ok || body.error || body.result === undefined) {
      throw new Error(`database returned ${response.status}${body.error ? `: ${body.error.slice(0, 200)}` : ""}`);
    }
    return body.result;
  }
}
