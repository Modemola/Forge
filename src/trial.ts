export type Phase = "testimony" | "cross" | "surprise" | "heart" | "verdict";

/** What happens in the middle of the trial, so that no two calls go the same way. */
export const TWISTS = ["witness", "turncoat", "countersuit", "judge", "settlement"] as const;
export type Twist = (typeof TWISTS)[number];

export function pickTwist(avoid?: Twist): Twist {
  const choices = TWISTS.filter((twist) => twist !== avoid);
  return choices[Math.floor(Math.random() * choices.length)]!;
}

const ORDER: Phase[] = ["testimony", "cross", "surprise", "heart", "verdict"];
/** Everyone knows the facts by the time of an appeal, so it is shorter. */
const APPEAL_ORDER: Phase[] = ["testimony", "cross", "surprise", "verdict"];
const MAX_HOLDS = 2;
/** After this long we go straight to the verdict, so a call stays near three minutes. */
export const WRAP_UP_MS = 200_000;

/** Decides where the trial is. The model writes the lines; this keeps the shape. */
export class Trial {
  #step = 0;
  #holds = 0;
  interruptions = 0;
  care = false;
  readonly #order: Phase[];
  readonly startedAt: number;

  readonly twist: Twist;
  /** Which way the judge leans. "plaintiff" means the caller, including on an appeal. */
  readonly tie: "plaintiff" | "defendant";

  constructor(now = Date.now(), twist: Twist = "witness", tie: "plaintiff" | "defendant" = "plaintiff", appeal = false) {
    this.#order = appeal ? APPEAL_ORDER : ORDER;
    this.twist = twist;
    this.tie = tie;
    this.startedAt = now;
  }

  phase(now = Date.now()): Phase {
    if (this.#step >= 1 && now - this.startedAt > WRAP_UP_MS) return "verdict";
    return this.#order[this.#step] ?? "verdict";
  }

  advance(): void {
    this.#step = Math.min(this.#step + 1, this.#order.length - 1);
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
