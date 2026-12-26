import { createHmac } from "node:crypto";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Ruling } from "./ruling.ts";
import { TWISTS, type Twist } from "./trial.ts";

/** What the court keeps about a caller who agreed to be remembered. */
export type Memory = {
  /** The judge's opening line next time. */
  greeting: string;
  title: string;
  winner: Ruling["winner"];
  twist: Twist;
  visits: number;
};

const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

/**
 * One small file per caller who said yes. The file name is a keyed hash of the
 * phone number, so the number itself is never written down.
 */
export class MemoryStore {
  #dir: string;
  #secret: string;

  constructor(secret: string, dir = process.env.MEMORY_DIR || "data/memories") {
    this.#secret = secret;
    this.#dir = dir;
  }

  /** Null for withheld numbers, which could be anybody. */
  key(phone: string): string | null {
    if (!/^\+\d{8,15}$/.test(phone)) return null;
    return createHmac("sha256", this.#secret).update(`caller:${phone}`).digest("hex");
  }

  async get(key: string, now = Date.now()): Promise<Memory | null> {
    try {
      const path = this.#path(key);
      if (now - (await stat(path)).mtimeMs > KEEP_MS) return null;
      const memory = JSON.parse(await readFile(path, "utf8")) as Memory;
      return memory.greeting && TWISTS.includes(memory.twist) ? memory : null;
    } catch {
      return null;
    }
  }

  async save(key: string, memory: Memory): Promise<void> {
    await mkdir(this.#dir, { recursive: true });
    await writeFile(`${this.#path(key)}.tmp`, JSON.stringify(memory));
    await rename(`${this.#path(key)}.tmp`, this.#path(key));
  }

  async forget(key: string): Promise<void> {
    await unlink(this.#path(key)).catch(() => {});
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
