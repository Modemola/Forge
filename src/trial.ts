export type Phase = "testimony" | "cross" | "surprise" | "heart" | "verdict";

const ORDER: Phase[] = ["testimony", "cross", "surprise", "heart", "verdict"];
const MAX_HOLDS = 2;
/** After this long we go straight to the verdict, so a call stays near three minutes. */
export const WRAP_UP_MS = 200_000;

/** Decides where the trial is. The model writes the lines; this keeps the shape. */
export class Trial {
  #step = 0;
  #holds = 0;
  interruptions = 0;
  care = false;
  readonly startedAt: number;

  constructor(now = Date.now()) {
    this.startedAt = now;
  }

  phase(now = Date.now()): Phase {
    if (this.#step >= 1 && now - this.startedAt > WRAP_UP_MS) return "verdict";
    return ORDER[this.#step] ?? "verdict";
  }

  advance(): void {
    this.#step = Math.min(this.#step + 1, ORDER.length - 1);
    this.#holds = 0;
  }

  /** The model asked to stay in this phase. False once it has asked too often. */
  hold(): boolean {
    this.#holds += 1;
    return this.#holds <= MAX_HOLDS;
  }

  get canHold(): boolean {
    return this.#holds < MAX_HOLDS;
  }
}
