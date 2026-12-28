import Anthropic from "@anthropic-ai/sdk";
import type { Role } from "./cast.ts";
import { SYSTEM_PROMPT } from "./script.ts";
import type { Phase } from "./trial.ts";

export type Segment = { role: Role; text: string };

/** One exchange: what the caller said, the stage direction, and what was heard back. */
export type Turn = { caller: string; cue: string; spoken: Segment[]; note?: string };

/** What the writer sees of its own earlier replies. */
export function script(turn: Turn): string {
  const speeches = turn.spoken.map((s) => `@${s.role} ${s.text}`);
  return (turn.note?.trim() ? [`@NOTE ${turn.note.trim()}`, ...speeches] : speeches).join("\n");
}

export type Scene = {
  turns: Turn[];
  phase: Phase;
  care: boolean;
  /** The start of a reply that broke off, when another writer has to finish it. */
  begun?: string;
};

export interface Brain {
  /** Streams stage text for the last turn in the scene. */
  perform(scene: Scene, signal: AbortSignal): AsyncIterable<string>;
}

export const MODEL = process.env.COURT_MODEL || "claude-opus-5-6";

export function toMessages(turns: Turn[]): Anthropic.Beta.BetaMessageParam[] {
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const turn of turns) {
    messages.push({ role: "user", content: turn.caller });
    messages.push({ role: "system", content: turn.cue });
    if (turn.spoken.length) {
      messages.push({
        role: "assistant",
        content: script(turn),
      });
    }
  }
  return messages;
}

export class ClaudeBrain implements Brain {
  #client: Anthropic;

  constructor(client = new Anthropic({ maxRetries: 1, timeout: 20_000 })) {
    this.#client = client;
  }

  async *perform(scene: Scene, signal: AbortSignal): AsyncIterable<string> {
    const stream = this.#client.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 4000,
        output_config: { effort: "low" },
        cache_control: { type: "ephemeral" },
        system: SYSTEM_PROMPT,
        messages: toMessages(scene.turns),
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      },
      { signal },
    );
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
    }
    const { stop_reason } = await stream.finalMessage();
    if (stop_reason === "refusal") throw new Error("The model declined this turn");
  }
}

/** Canned lines about an alarm clock, for working without an API key. */
export class ScriptedBrain implements Brain {
  async *perform(scene: Scene): AsyncIterable<string> {
    const text = scene.care ? CARE : LINES[scene.phase];
    for (const chunk of text.match(/.{1,7}/gs) ?? []) yield chunk;
  }
}

const CARE = "@CLERK I'm glad you told me. Is there someone you trust who you could call tonight?";

const LINES: Record<Phase, string> = {
  testimony:
    "@JUDGE The charge is the willful destruction of mornings. I call the alarm clock.\n@DEFENDANT [exhausted] He set me for six, Your Honor. I rang at six. He hit me. Nine times.\n@JUDGE Is that true?",
  cross: "@DEFENDANT I'd like to countersue.\n@JUDGE For what?\n@DEFENDANT My snooze button. It used to click.\n@JUDGE How do you answer that?",
  surprise:
    "@CLERK A surprise witness, Your Honor! The running shoes.\n@WITNESS [quietly] We used to go out every morning.\n@JUDGE When did that stop?",
  heart: "@DEFENDANT You used to be up before me.\n@JUDGE What changed?",
  verdict:
    "@JUDGE I find the alarm clock not guilty. It did exactly what you asked. You are sentenced to one early night. Tonight.\n@DEFENDANT Thank you, Your Honor.\n@JUDGE Court is adjourned.",
};
