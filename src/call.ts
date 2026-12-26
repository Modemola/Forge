import type { Brain, Segment, Turn } from "./brain.ts";
import { VOICES, type Role } from "./cast.ts";
import {
  ABANDONED, CARE_CHECK, CUT_SHORT_VERDICT, LOST_THREAD, MISTRIAL, NUDGES, OPENING, TROUBLE,
  direction, soundsSerious, type Line,
} from "./script.ts";
import { StageParser } from "./stage-parser.ts";
import { Trial, type Phase } from "./trial.ts";

/** Messages we send to Conversation Relay. */
export type Outbound =
  | { type: "text"; token: string; last: boolean; interruptible: boolean }
  | { type: "config"; language: { ttsProvider: "ElevenLabs"; voice: string } }
  | { type: "end" };

/** The messages from Conversation Relay that we act on. */
export type Inbound = {
  type?: string;
  voicePrompt?: string;
  last?: boolean;
  utteranceUntilInterrupt?: string;
  name?: string;
  value?: unknown;
  description?: string;
};

export type CallOptions = {
  send: (message: Outbound) => void;
  brain: Brain;
  /** Called once, when the verdict has been delivered. */
  onVerdict?: (turns: Turn[]) => void;
  /** Spoken after the verdict, such as where to find the ruling. */
  farewell?: Line[];
  timing?: Partial<Timing>;
};

type Timing = {
  msPerChar: number;
  silenceMs: number;
  careSilenceMs: number;
  settleMs: number;
  firstWordMs: number;
  maxCallMs: number;
};

const TIMING: Timing = {
  msPerChar: 65,
  silenceMs: 9_000,
  careSilenceMs: 30_000,
  settleMs: 1_200,
  firstWordMs: 10_000,
  maxCallMs: 8 * 60_000,
};

export class CourtCall {
  readonly trial = new Trial();
  readonly turns: Turn[] = [];

  #options: CallOptions;
  #timing: Timing;
  #send: (message: Outbound) => void;

  #role: Role | null = null;
  #held: string | null = null;
  #interruptible = true;

  #generation: AbortController | null = null;
  #cutOff: Role | null = null;
  #failures = 0;
  #nudges = 0;
  #closing = false;
  #ended = false;

  #playUntil = 0;
  #speaking = false;
  #heardStart = false;
  #lastStop = 0;
  #waiting: NodeJS.Timeout | null = null;
  #limit: NodeJS.Timeout;

  constructor(options: CallOptions) {
    this.#options = options;
    this.#send = options.send;
    this.#timing = { ...TIMING, ...options.timing };
    this.#limit = setTimeout(() => {
      if (!this.trial.care && !this.#closing) this.#close(MISTRIAL);
    }, this.#timing.maxCallMs);
  }

  get ended(): boolean {
    return this.#ended;
  }

  /** True while a reply is still being written. */
  get busy(): boolean {
    return this.#generation !== null;
  }

  open(): void {
    this.#say(OPENING);
    this.#listen();
  }

  /** Points the call at a new socket after a dropped connection. */
  attach(send: (message: Outbound) => void): void {
    this.#send = send;
    this.#role = null;
  }

  handle(message: Inbound): void {
    if (this.#ended) return;
    switch (message.type) {
      case "prompt":
        if (message.last !== false && message.voicePrompt?.trim()) void this.#respond(message.voicePrompt.trim());
        break;
      case "interrupt":
        this.#interrupted(message.utteranceUntilInterrupt ?? "");
        break;
      case "info":
        if (message.name === "agentSpeaking") this.#speaker(isOn(message.value));
        break;
      case "error":
        console.warn("Conversation Relay error:", message.description);
        break;
    }
  }

  dispose(): void {
    this.#ended = true;
    this.#generation?.abort();
    this.#stopWaiting();
    clearTimeout(this.#limit);
  }

  // The conversation

  async #respond(said: string): Promise<void> {
    if (this.#closing) return;
    this.#stopWaiting();
    this.#nudges = 0;

    // The caller carried on before we answered, so treat it as one statement.
    this.#generation?.abort();
    this.#generation = null;
    const previous = this.turns.at(-1);
    if (previous && previous.spoken.length === 0) {
      this.turns.pop();
      said = `${previous.caller} ${said}`;
    }

    if (!this.trial.care && soundsSerious(said)) {
      this.trial.care = true;
      const turn: Turn = { caller: said, cue: direction(this.trial, "testimony", null), spoken: [] };
      this.turns.push(turn);
      this.#say(CARE_CHECK, turn);
      this.#listen();
      return;
    }

    const phase = this.trial.phase();
    const turn: Turn = { caller: said, cue: direction(this.trial, phase, this.#cutOff), spoken: [] };
    this.#cutOff = null;
    this.turns.push(turn);

    const generation = new AbortController();
    this.#generation = generation;
    const outcome = await this.#perform(turn, phase, generation);
    if (outcome === "superseded" || this.#ended) return;
    this.#generation = null;

    if (outcome === "failed") {
      this.#failures += 1;
      if (this.trial.care) this.#say(CARE_FALLBACK, turn);
      else if (this.#failures >= 3) return this.#close(MISTRIAL);
      else this.#say(turn.spoken.length ? LOST_THREAD : TROUBLE, turn.spoken.length ? turn : undefined);
      return this.#listen();
    }

    this.#failures = 0;
    if (this.#closing) {
      this.#options.onVerdict?.(this.turns);
      return this.#close(this.#options.farewell ?? []);
    }
    this.#listen();
  }

  async #perform(turn: Turn, phase: Phase, generation: AbortController): Promise<"done" | "failed" | "superseded"> {
    const parser = new StageParser();
    let role: Role = this.trial.care ? "CLERK" : "JUDGE";
    let stay = this.trial.care;
    let started = false;
    let timedOut = false;

    const firstWord = setTimeout(() => {
      timedOut = true;
      generation.abort();
    }, this.#timing.firstWordMs);

    const play = (events: ReturnType<StageParser["push"]>) => {
      for (const event of events) {
        if (event.kind === "directive") {
          if (event.name === "HOLD") stay = this.trial.hold();
          else this.trial.care = event.name === "CARE";
          if (event.name !== "HOLD") stay = true;
        } else if (event.kind === "note") {
          turn.note = (turn.note ?? "") + event.text;
        } else if (event.kind === "speaker") {
          role = event.role;
        } else if (started || event.text.trim()) {
          if (!started) {
            started = true;
            clearTimeout(firstWord);
            // Decided as soon as speech starts, so an interruption still counts as this phase.
            if (!stay) {
              if (phase === "verdict") this.#closing = true;
              this.trial.advance();
            }
            this.#interruptible = !this.#closing;
          }
          this.#speak(role, event.text, turn.spoken);
        }
      }
    };

    try {
      const scene = { turns: this.turns, phase, care: this.trial.care };
      for await (const chunk of this.#options.brain.perform(scene, generation.signal)) {
        if (generation.signal.aborted) break;
        play(parser.push(chunk));
      }
      if (!generation.signal.aborted) play(parser.flush());
    } catch (error) {
      if (!generation.signal.aborted) {
        console.error("Brain failed:", error instanceof Error ? error.message : error);
        this.#finishReply();
        // A verdict that broke off part-way still ends the case.
        if (!this.#closing) return "failed";
        this.#say(CUT_SHORT_VERDICT, turn);
        return "done";
      }
    } finally {
      clearTimeout(firstWord);
    }
    if (generation.signal.aborted) return timedOut ? "failed" : "superseded";
    this.#finishReply();
    return started ? "done" : "failed";
  }

  #interrupted(heard: string): void {
    if (this.#closing) return;
    this.#stopWaiting();
    this.#generation?.abort();
    this.#generation = null;
    this.#held = null;
    this.#role = null;
    this.#playUntil = Date.now();

    const turn = this.turns.at(-1);
    if (turn?.spoken.length) {
      const trimmed = trimToHeard(turn.spoken, heard);
      turn.spoken = trimmed.spoken;
      this.#cutOff = trimmed.cutOff;
      this.trial.interruptions += 1;
    }
    // Usually their words follow at once. If not, we should not sit in silence.
    this.#listen();
  }

  #close(lines: Line[]): void {
    this.#closing = true;
    this.#stopWaiting();
    this.#generation?.abort();
    this.#interruptible = false;
    this.#say(lines);
    this.#whenQuiet(() => {
      this.#send({ type: "end" });
      this.dispose();
    });
  }

  // Speaking

  #say(lines: Line[], turn?: Turn): void {
    if (!this.#closing) this.#interruptible = true;
    for (const line of lines) {
      this.#finishReply();
      this.#speak(line.role, line.text, turn?.spoken);
    }
    this.#finishReply();
  }

  #speak(role: Role, text: string, record?: Segment[]): void {
    const previous = record?.at(-1);
    const newSpeech = this.#held === null || role !== this.#role;
    if (newSpeech) text = text.trimStart();
    if (!text) return;

    if (role !== this.#role) {
      // Voice changes apply to the next text sent, so close the last speech first.
      this.#finishReply();
      this.#send({ type: "config", language: { ttsProvider: "ElevenLabs", voice: VOICES[role] } });
      this.#role = role;
    }
    // One chunk is always held back so that the final one can carry `last`.
    if (this.#held !== null) this.#emit(this.#held, false);
    this.#held = text;

    if (record) {
      if (previous?.role === role && !newSpeech) previous.text += text;
      else record.push({ role, text });
    }
  }

  #finishReply(): void {
    if (this.#held === null) return;
    this.#emit(this.#held, true);
    this.#held = null;
  }

  #emit(token: string, last: boolean): void {
    const now = Date.now();
    if (this.#playUntil < now) {
      this.#playUntil = now;
      this.#heardStart = false;
    }
    this.#playUntil += token.length * this.#timing.msPerChar;
    this.#send({ type: "text", token, last, interruptible: this.#interruptible });
  }

  // Listening

  #speaker(on: boolean): void {
    this.#speaking = on;
    if (on) this.#heardStart = true;
    else this.#lastStop = Date.now();
  }

  /**
   * Runs once our voices have finished. Uses Twilio's speaker events when they
   * arrive, and an estimate from the length of the text when they do not.
   */
  #whenQuiet(then: () => void): void {
    this.#stopWaiting();
    const check = () => {
      const now = Date.now();
      const heardTheEnd = this.#heardStart && !this.#speaking && now - this.#lastStop > this.#timing.settleMs;
      const overdue = now > this.#playUntil + (this.#speaking ? 15_000 : this.#timing.settleMs);
      if (heardTheEnd || overdue) then();
      else this.#waiting = setTimeout(check, Math.min(200, this.#timing.settleMs));
    };
    check();
  }

  #listen(): void {
    if (this.#ended || this.#closing) return;
    this.#whenQuiet(() => {
      const wait = this.trial.care ? this.#timing.careSilenceMs : this.#timing.silenceMs;
      this.#waiting = setTimeout(() => this.#silence(), wait);
    });
  }

  #silence(): void {
    if (this.trial.care) {
      // Never hang up on someone who may be in distress.
      this.#say(CARE_WAITING);
      return this.#listen();
    }
    const nudge = NUDGES[this.#nudges];
    if (!nudge) return this.#close(ABANDONED);
    this.#nudges += 1;
    const turn = this.turns.at(-1);
    this.#say(nudge, turn?.spoken.length ? turn : undefined);
    this.#listen();
  }

  #stopWaiting(): void {
    if (this.#waiting) clearTimeout(this.#waiting);
    this.#waiting = null;
  }
}

const CARE_WAITING: Line[] = [{ role: "CLERK", text: "I'm still here. Take your time." }];

const CARE_FALLBACK: Line[] = [
  {
    role: "CLERK",
    text: "I'm having trouble with the line, and I don't want to leave you without help. If you might be in danger, please call your local emergency number now. You can also find a free helpline for your country at find a helpline dot com.",
  },
];

function isOn(value: unknown): boolean {
  return value === true || value === "on" || value === "true";
}

/** Drops whatever the caller talked over, so the court only remembers what they heard. */
export function trimToHeard(spoken: Segment[], heard: string): { spoken: Segment[]; cutOff: Role | null } {
  const last = spoken.at(-1)?.role ?? null;
  const target = letters(heard);
  if (!target) return { spoken, cutOff: last };

  for (let i = 0; i < spoken.length; i++) {
    const joined = letters(spoken.slice(i).map((s) => s.text).join(" "));
    if (!joined.startsWith(target)) continue;
    let left = target.length;
    const kept = spoken.slice(0, i);
    for (const segment of spoken.slice(i)) {
      const size = letters(segment.text).length;
      if (size < left) {
        kept.push(segment);
        left -= size;
        continue;
      }
      kept.push({ role: segment.role, text: takeLetters(segment.text, left) });
      return { spoken: kept, cutOff: segment.role };
    }
  }
  return { spoken, cutOff: last };
}

const TAG = /\[[^\]]*\]/g;

function letters(text: string): string {
  return text.replace(TAG, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function takeLetters(text: string, count: number): string {
  const plain = text.replace(TAG, "").trimStart();
  let end = 0;
  for (const char of plain) {
    if (count === 0) break;
    if (letters(char)) count -= 1;
    end += char.length;
  }
  return plain.slice(0, end);
}
