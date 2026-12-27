import { createHmac } from "node:crypto";
import type { Ruling } from "./ruling.ts";
import { TWISTS, type Twist } from "./trial.ts";
import { FileVault, type Vault } from "./vault.ts";

/** What the court keeps about a caller who agreed to be remembered. */
export type Memory = {
  /** The judge's opening line next time. */
  greeting: string;
  title: string;
  winner: Ruling["winner"];
  /** So that the next trial has a different surprise. */
  twist: Twist;
};

/**
 * One small entry per caller who said yes. Its name is a keyed hash of the
 * phone number, so the number itself is never written down.
 */
export class MemoryStore {
  #vault: Vault;
  #secret: string;

  constructor(secret: string, vault: Vault = new FileVault(process.env.MEMORY_DIR || "data/memories")) {
    this.#secret = secret;
    this.#vault = vault;
  }

  /** Null for withheld numbers, which could be anybody. */
  key(phone: string): string | null {
    if (!/^\+\d{8,15}$/.test(phone)) return null;
    return createHmac("sha256", this.#secret).update(`caller:${phone}`).digest("hex");
  }

  /** A caller the court cannot look up is treated as new. */
  async get(key: string): Promise<Memory | null> {
    try {
      const memory = JSON.parse((await this.#vault.get(key)) ?? "null") as Memory | null;
      return memory?.greeting && TWISTS.includes(memory.twist) ? memory : null;
    } catch {
      return null;
    }
  }

  async save(key: string, memory: Memory): Promise<void> {
    await this.#vault.set(key, JSON.stringify(memory));
  }

  async forget(key: string): Promise<void> {
    await this.#vault.delete(key);
  }

  async purge(now = Date.now()): Promise<void> {
    await this.#vault.purge(now);
  }
}
