import {
  appealOpening, caseNumber, NO_SUCH_CASE, wantsAppeal, WHICH_CASE, type Appeal,
} from "./appeal.ts";
import type { Brain, Segment, Turn } from "./brain.ts";
import { VOICES, type Role } from "./cast.ts";
import {
  ABANDONED, ASK_TO_REMEMBER, CARE_CHECK, CUT_SHORT_VERDICT, FORGOTTEN, FORGOTTEN_AT_THE_END, GENTLE_STALLING, LOST_THREAD, MISTRIAL, NOT_REMEMBERED, NUDGES, OPENING, REMEMBERED, STALLING, TROUBLE,
  agrees, asksToBeForgotten, direction, isTender, soundsSerious, welcomeBack, type Line,
} from "./script.ts";
import { StageParser, type Reaction } from "./stage-parser.ts";
import type { Memory } from "./memory.ts";
import { SOUND_MS, type Sound } from "./sounds.ts";
import { pickTwist, Trial, type Phase, type Twist } from "./trial.ts";

/** Messages we send to Conversation Relay. */
export type Outbound =
  | { type: "text"; token: string; last: boolean; interruptible: boolean }
  | { type: "config"; language: { ttsProvider: "ElevenLabs"; voice: string } }
  | { type: "play"; source: string; loop: 1; preemptible: boolean; interruptible: boolean }
  | { type: "end" };

/** The messages from Conversation Relay that we act on. */
export type Inbound = {
  type?: string;
  voicePrompt?: string;
  last?: boolean;
  utteranceUntilInterrupt?: string;
  name?: string;
  value?: unknown;
  digit?: string;
  description?: string;
};

export type CallOptions = {
  send: (message: Outbound) => void;
  brain: Brain;
  /** Called once, when the verdict has been delivered. */
  onVerdict?: (turns: Turn[], appeal?: Appeal) => void;
  /** Looks up an earlier ruling, so that a caller can appeal it. */
  findCase?: (id: string) => Promise<Appeal | null>;
  /** Said first, if not the usual words. */
  opening?: Line[];
  /** What they told the web page they are suing. */
  suing?: string;
  /** Spoken after the verdict, such as where to find the ruling. */
  farewell?: Line[];
  /** What we kept from last time, if the caller agreed to that. */
  memory?: Memory;
  /** Set when this caller can be remembered. Called only with their agreement. */
  onRemember?: () => void;
  onForget?: () => void;
  /** Where Twilio can fetch each sound. Without it, the court is silent. */
  soundUrl?: (sound: Sound) => string;
  twist?: Twist;
  lean?: "plaintiff" | "defendant";
  timing?: Partial<Timing>;
};

type Timing = {
  msPerChar: number;
  silenceMs: number;
  careSilenceMs: number;
  settleMs: number;
  firstWordMs: number;
  maxCallMs: number;
  maxCareMs: number;
  /** How long to think before the papers rustle, and before somebody speaks. */
  rustleMs: number;
  stallMs: number;
  answerMs: number;
};

/** How often the judge starts out on the caller's side. Left alone, the writer nearly always finds against them. */
const FRIENDLY = 0.5;

/** A trial needs about ten statements. More than this is somebody using up the AI allowance. */
const MAX_STATEMENTS = 60;
/** People in distress get far longer, and after that they still get an answer. */
const MAX_CARE_STATEMENTS = 200;
const MAX_STATEMENT_CHARS = 1_500;
/** At one check every half a minute, this is about a quarter of an hour without a word. */
const MAX_CARE_SILENCES = 30;
/** Long enough for anybody, but a place in the court cannot be held for ever. */
const MAX_CARE_MS = 60 * 60_000;

const TIMING: Timing = {
  msPerChar: 65,
  silenceMs: 9_000,
  careSilenceMs: 30_000,
  settleMs: 1_200,
  firstWordMs: 10_000,
  maxCallMs: 8 * 60_000,
  maxCareMs: MAX_CARE_MS,
  rustleMs: 900,
  stallMs: 3_000,
  answerMs: 7_000,
};

export class CourtCall {
  trial: Trial;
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
  /** The verdict has been given, so there is never a second one. */
  #decided = false;
  /** Waiting for the caller to say whether we may remember them. */
  #asking = false;
  #cared = false;
  #forgotten = false;
  /** They asked during the verdict, so they still have to be told. */
  #confirmForgotten = false;
  #statements = 0;
  #careSilences = 0;
  #stalls = Math.floor(Math.random() * STALLING.length);
  /** What the gallery did last. Laughter every time sounds canned. */
  #lastReaction: Reaction | null = null;
  #laughs = 0;
  #appeal: Appeal | undefined;
  /** The clerk is waiting for a case number, or looking one up. */
  #docket: "closed" | "asked" | "searching" = "closed";
  #keys = "";
  #suing = "";

  #playUntil = 0;
  #speaking = false;
  #heardStart = false;
  /** The longest sound in this stretch. A gap that short is the gallery, not the end. */
  #longestSound = 0;
  /** What was said to fill the wait before this reply. It is not part of the reply. */
  #filler = "";
  #lastStop = 0;
  #waiting: NodeJS.Timeout | null = null;
  #limit: NodeJS.Timeout;
  #began = Date.now();

  constructor(options: CallOptions) {
    this.#options = options;
    const { memory } = options;
    // A caller who lost last time is due some luck.
    const tie = options.lean ?? (memory ? (memory.winner === "plaintiff" ? "defendant" : "plaintiff") : Math.random() < FRIENDLY ? "plaintiff" : "defendant");
    this.trial = new Trial(Date.now(), options.twist ?? pickTwist(memory?.twist), tie);
    this.#send = options.send;
    this.#suing = options.suing ?? "";
    this.#timing = { ...TIMING, ...options.timing };
    this.#limit = setTimeout(() => this.#overtime(), this.#timing.maxCallMs);
  }

  /** A trial has a time limit. Somebody in distress has a far longer one, until the trial goes on. */
  #overtime(): void {
    // A verdict may still turn into a serious moment, so the clock keeps running.
    if (!this.#closing && !this.trial.care) return this.#close(MISTRIAL);
    if (!this.#closing && Date.now() - this.#began > this.#timing.maxCareMs) return this.#close(CARE_LIMIT);
    this.#limit = setTimeout(() => this.#overtime(), Math.min(60_000, this.#timing.maxCallMs));
  }

  /** True once the verdict has begun. From then on nobody can interrupt. */
  get closing(): boolean {
    return this.#closing;
  }

  get ended(): boolean {
    return this.#ended;
  }

  /** True while a reply is still being written. */
  get busy(): boolean {
    return this.#generation !== null;
  }

  open(appeal?: Appeal): void {
    if (appeal) return this.#openAppeal(appeal);
    // Something worrying in the box on the web page counts as having been said.
    if (soundsSerious(this.#suing)) {
      const said = this.#suing;
      this.#suing = "";
      this.#pauseComedy(said);
      return;
    }
    this.#play("order");
    this.#say(this.#options.memory ? welcomeBack(this.#options.memory) : (this.#options.opening ?? OPENING));
    this.#listen();
  }

  #openAppeal(appeal: Appeal): void {
    this.#appeal = appeal;
    this.#suing = "";
    this.#docket = "closed";
    this.trial = new Trial(Date.now(), undefined, this.#options.lean ?? (Math.random() < FRIENDLY ? "plaintiff" : "defendant"), true);
    this.#play("gavel");
    this.#say(appealOpening(appeal));
    this.#listen();
  }

  /** True if these words were about finding an old case, and have been dealt with. */
  #atTheDocket(said: string): boolean {
    const { findCase } = this.#options;
    if (this.#docket === "searching") return true;
    if (!findCase || this.#appeal || this.turns.length || soundsSerious(said)) return false;
    const id = caseNumber(said);
    if (!wantsAppeal(said) && !(id && this.#docket === "asked")) {
      this.#docket = "closed";
      return false;
    }
    if (!id) {
      this.#docket = "asked";
      this.#say(WHICH_CASE);
      this.#listen();
      return true;
    }
    this.#docket = "searching";
    void findCase(id).catch(() => null).then((appeal) => {
      // Much can happen while we look. A serious moment must never end in a gavel.
      if (this.#ended || this.#closing || this.trial.care) {
        this.#docket = "closed";
        return;
      }
      if (appeal) return this.#openAppeal(appeal);
      this.#docket = "asked";
      this.#say(NO_SUCH_CASE);
      this.#listen();
    });
    return true;
  }

  /** Six keys on the phone's keypad are a case number. */
  #pressed(digit: string): void {
    if (digit === "*" || digit === "#") this.#keys = "";
    if (!/^\d$/.test(digit) || this.turns.length || this.#appeal) return;
    this.#keys += digit;
    this.#listen();
    if (this.#keys.length < 6) return;
    const id = this.#keys;
    this.#keys = "";
    void this.#respond(`Appeal case ${id}`);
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
        if (message.last === false) this.#stillTalking();
        else if (message.voicePrompt?.trim()) void this.#respond(message.voicePrompt.trim());
        break;
      case "interrupt":
        this.#interrupted(message.utteranceUntilInterrupt ?? "");
        break;
      case "dtmf":
        this.#pressed(message.digit ?? "");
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
    const serious = soundsSerious(said);
    if (this.#asking) {
      this.#asking = false;
      if (!serious) return this.#remember(agrees(said));
      this.#closing = false;
    }
    let forget = Boolean(this.#options.onForget) && asksToBeForgotten(said);
    // They are forgotten either way, but the answer has to be to the serious part.
    if (forget && serious) {
      this.#options.onForget!();
      this.#forgotten = true;
      forget = false;
    }
    if (this.#closing) {
      if (forget && !this.#forgotten) {
        this.#forgotten = true;
        this.#options.onForget!();
        if (this.#generation) this.#confirmForgotten = true;
        else this.#close(FORGOTTEN_AT_THE_END);
        return;
      }
      // Even a verdict stops for this.
      if (this.trial.care || !serious) return;
      this.#closing = false;
    }
    this.#stopWaiting();
    this.#nudges = 0;
    this.#careSilences = 0;
    this.#statements += 1;
    if (!this.trial.care && this.#statements > MAX_STATEMENTS && !serious) return this.#close(MISTRIAL);

    if (forget) {
      this.#generation?.abort();
      this.#generation = null;
      this.#forgotten = true;
      this.#options.onForget!();
      this.#say(FORGOTTEN);
      return this.#listen();
    }

    // The caller carried on before we answered, so treat it as one statement.
    this.#generation?.abort();
    this.#generation = null;
    const previous = this.turns.at(-1);
    if (previous && previous.spoken.length === 0) {
      this.turns.pop();
      said = `${previous.caller} ${said}`;
    }

    if (!this.trial.care && soundsSerious(said)) {
      return this.#pauseComedy(said);
    }

    if (this.trial.care && this.#statements > MAX_CARE_STATEMENTS) {
      this.#say(CARE_FALLBACK);
      return this.#listen();
    }

    if (!this.trial.care && this.#atTheDocket(said)) return;
    said = said.slice(-MAX_STATEMENT_CHARS);

    if (this.#suing) {
      said = `I'm suing ${this.#suing}. ${said}`;
      this.#suing = "";
    }
    const phase = this.trial.phase();
    const turn: Turn = { caller: said, cue: direction(this.trial, phase, this.#cutOff, this.#forgotten ? undefined : this.#options.memory, this.#appeal, said, this.#decided), spoken: [] };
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
    // They were only joking after the verdict.
    if (this.#decided && !this.trial.care) return this.#afterVerdict();
    if (this.#closing) {
      this.#decided = true;
      this.#play("gavel");
      this.#options.onVerdict?.(this.turns, this.#appeal);
      return this.#afterVerdict();
    }
    this.#listen();
  }

  #pauseComedy(said: string): void {
    this.trial.care = true;
    this.#cared = true;
    const turn: Turn = { caller: said, cue: direction(this.trial, "testimony", null), spoken: [] };
    this.turns.push(turn);
    this.#say(CARE_CHECK, turn);
    this.#listen();
  }

  /** They have started an answer and not finished it, so this is not silence. */
  #stillTalking(): void {
    if (!this.#waiting) return;
    if (this.#asking) return this.#awaitAnswer();
    this.#nudges = 0;
    this.#careSilences = 0;
    this.#listen();
  }

  #afterVerdict(): void {
    const { memory, onRemember } = this.#options;
    const farewell = [...(this.#confirmForgotten ? FORGOTTEN_AT_THE_END : []), ...(this.#options.farewell ?? [])];
    // Nothing is kept from a call that turned serious.
    if (!onRemember || this.#cared || this.#forgotten) return this.#close(farewell);
    if (memory) {
      onRemember();
      return this.#close(farewell);
    }
    this.#interruptible = true;
    this.#say(ASK_TO_REMEMBER);
    this.#asking = true;
    this.#awaitAnswer();
  }

  #awaitAnswer(): void {
    this.#whenQuiet(() => {
      this.#waiting = setTimeout(() => {
        this.#asking = false;
        this.#remember(false);
      }, this.#timing.answerMs);
    });
  }

  #remember(yes: boolean): void {
    if (yes) this.#options.onRemember?.();
    this.#close([...(yes ? REMEMBERED : NOT_REMEMBERED), ...(this.#options.farewell ?? [])]);
  }

  async #perform(turn: Turn, phase: Phase, generation: AbortController): Promise<"done" | "failed" | "superseded"> {
    const parser = new StageParser();
    let role: Role = this.trial.care ? "CLERK" : "JUDGE";
    let stay = this.trial.care;
    let started = false;
    let reaction: Reaction | null = null;
    let reacted = false;
    const before = this.#lastReaction;
    this.#lastReaction = null;
    let timedOut = false;
    this.#filler = "";

    // Started again by every piece that arrives, so a writer that stops half-way is noticed too.
    const quiet = setTimeout(() => {
      timedOut = true;
      generation.abort();
    }, this.#timing.firstWordMs);
    // Cover the pause while the writer thinks, unless this is a serious moment.
    const cover = this.trial.care
      ? []
      : [
          setTimeout(() => this.#play(this.#waitingSound(phase)), this.#timing.rustleMs),
          setTimeout(() => {
            const line = phase === "heart" || isTender(turn.caller) ? GENTLE_STALLING : STALLING[this.#stalls++ % STALLING.length]!;
            this.#filler = line.text;
            this.#say([line]);
            // Something to listen to if the wait goes on.
            this.#play("papers");
          }, this.#timing.stallMs),
        ];
    const spoken = () => cover.forEach(clearTimeout);
    generation.signal.addEventListener("abort", spoken);
    let broke = false;

    const play = (events: ReturnType<StageParser["push"]>) => {
      for (const event of events) {
        if (event.kind === "directive") {
          if (event.name === "HOLD") stay = this.trial.hold();
          else this.trial.care = event.name === "CARE";
          if (this.trial.care) {
            this.#cared = true;
            // Even half-way through a verdict, this is no longer a comedy.
            this.#closing = false;
            this.#interruptible = true;
          }
          if (event.name !== "HOLD") stay = true;
        } else if (event.kind === "note") {
          turn.note = (turn.note ?? "") + event.text;
        } else if (event.kind === "speaker") {
          role = event.role;
        } else if (event.kind === "reaction") {
          // One each time, or the gallery wears out its welcome. Held until somebody
          // speaks again, so that the caller never has to talk over it.
          if (started && !reacted && event.name !== before && this.#fits(event.name, phase, turn.caller)) reaction = event.name;
        } else if (started || event.text.trim()) {
          if (!started) {
            started = true;
            spoken();
            // Decided as soon as speech starts, so an interruption still counts as this phase.
            if (!stay) {
              if (phase === "verdict") this.#closing = true;
              this.trial.advance();
            }
            this.#interruptible = !this.#closing;
          }
          if (reaction && event.text.trim()) {
            if (phase === "verdict") reaction = outcome(turn.spoken) ?? reaction;
            this.#play(reaction === "LAUGH" && this.#laughs++ % 2 === 0 ? "chuckle" : REACTION_SOUNDS[reaction]);
            this.#lastReaction = reaction;
            reaction = null;
            reacted = true;
          }
          this.#speak(role, event.text, turn.spoken);
        }
      }
    };
    try {
      const scene = { turns: this.turns, phase, care: this.trial.care };
      for await (const chunk of this.#options.brain.perform(scene, generation.signal)) {
        if (generation.signal.aborted) break;
        quiet.refresh();
        play(parser.push(chunk));
      }
      if (!generation.signal.aborted) play(parser.flush());
    } catch (error) {
      if (!generation.signal.aborted) {
        console.error("Brain failed:", error instanceof Error ? error.message : error);
        broke = true;
      }
    } finally {
      clearTimeout(quiet);
      spoken();
    }
    if (generation.signal.aborted && !timedOut) return "superseded";
    if (broke || timedOut) {
      this.#finishReply();
      // A verdict that broke off part-way still ends the case.
      if (!this.#closing) return "failed";
      this.#say(CUT_SHORT_VERDICT, turn);
      return "done";
    }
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
      const trimmed = trimToHeard(turn.spoken, heard, this.#filler);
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

  /** What the room does while the writer thinks. It says what is about to happen. */
  #waitingSound(phase: Phase): Sound {
    if (phase === "surprise") return "door";
    return phase === "testimony" || phase === "verdict" ? "murmur" : "papers";
  }

  /** Nobody laughs when a caller has opened up, or while the comedy is paused. */
  #fits(name: Reaction, phase: Phase, said: string): boolean {
    if (this.trial.care || this.#cared || phase === "heart" || isTender(said)) return false;
    return (phase === "verdict") === (name === "CHEER" || name === "GROAN");
  }

  /** Waiting sounds stop as soon as somebody speaks. The rest are heard to the end. */
  #play(sound: Sound): void {
    const source = this.#options.soundUrl?.(sound);
    if (!source) return;
    this.#finishReply();
    const waiting = sound === "papers" || sound === "murmur" || sound === "door";
    const gallery = sound === "chuckle" || Object.values(REACTION_SOUNDS).includes(sound);
    if (!waiting) {
      this.#newStretch();
      this.#playUntil += SOUND_MS[sound];
      this.#longestSound = Math.max(this.#longestSound, SOUND_MS[sound]);
    }
    this.#send({ type: "play", source, loop: 1, preemptible: waiting, interruptible: waiting || (gallery && this.#interruptible) });
  }

  #finishReply(): void {
    if (this.#held === null) return;
    this.#emit(this.#held, true);
    this.#held = null;
  }

  #emit(token: string, last: boolean): void {
    this.#newStretch();
    this.#playUntil += token.length * this.#timing.msPerChar;
    this.#send({ type: "text", token, last, interruptible: this.#interruptible });
  }

  /** If everything so far has been heard, the clock starts again from now. */
  #newStretch(): void {
    const now = Date.now();
    if (this.#playUntil >= now) return;
    this.#playUntil = now;
    this.#heardStart = false;
    this.#longestSound = 0;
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
      const heardTheEnd = this.#heardStart && !this.#speaking && now - this.#lastStop > this.#timing.settleMs + this.#longestSound;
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
      // Never hang up on someone who may be in distress. After this long, nobody is there.
      if (++this.#careSilences > MAX_CARE_SILENCES) return this.#close(CARE_GOODBYE);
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

/** The gallery is on the caller's side, whatever the writer thinks. */
function outcome(spoken: Segment[]): Reaction | null {
  const said = spoken.map((s) => s.text).join(" ");
  if (/\boverturn\b|\bfind for (the )?(plaintiff|you)\b/i.test(said)) return "CHEER";
  return /\bruling stands\b|\bfind (for|against)\b/i.test(said) ? "GROAN" : null;
}

const REACTION_SOUNDS: Record<Reaction, Sound> = { LAUGH: "laugh", GASP: "gasp", CHEER: "cheer", GROAN: "groan" };

const CARE_WAITING: Line[] = [{ role: "CLERK", text: "I'm still here. Take your time." }];

const CARE_GOODBYE: Line[] = [
  { role: "CLERK", text: "I haven't heard you for a while, so I'm going to let you go. If you need somebody, you can find a free helpline for your country at find a helpline dot com. Take care of yourself." },
];

const CARE_LIMIT: Line[] = [
  { role: "CLERK", text: "I'm so sorry, but this line has to close now. You don't have to go through this alone. You can find a free helpline for your country at find a helpline dot com, and if you are in danger, please call your local emergency number. Take care of yourself." },
];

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
export function trimToHeard(spoken: Segment[], heard: string, filler = ""): { spoken: Segment[]; cutOff: Role | null } {
  const last = spoken.at(-1)?.role ?? null;
  let target = letters(heard);
  if (!target) return { spoken, cutOff: last };
  const before = letters(filler);
  // They cut in before the reply itself began.
  if (before.startsWith(target)) return { spoken: [], cutOff: null };
  if (before && target.startsWith(before)) target = target.slice(before.length);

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

const TAG = /\[[^\[\]]*\]/g;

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
