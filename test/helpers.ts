import type { Brain, Scene } from "../src/brain.ts";
import { CourtCall, type CallOptions, type Outbound } from "../src/call.ts";
import { VOICES, type Role } from "../src/cast.ts";

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(check: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("Timed out waiting");
    await wait(5);
  }
}

/** Plays back prepared replies and records the scenes it was given. */
export class FakeBrain implements Brain {
  scenes: Scene[] = [];
  #replies: (string | Error | (() => AsyncIterable<string>))[];

  constructor(...replies: (string | Error | (() => AsyncIterable<string>))[]) {
    this.#replies = replies;
  }

  async *perform(scene: Scene): AsyncIterable<string> {
    this.scenes.push(structuredClone(scene));
    const reply = this.#replies.shift() ?? "@JUDGE Go on?";
    if (reply instanceof Error) throw reply;
    if (typeof reply === "function") yield* reply();
    else for (const chunk of reply.match(/.{1,5}/gs) ?? []) yield chunk;
  }
}

const NAMES = new Map(Object.entries(VOICES).map(([role, voice]) => [voice, role as Role]));

/** Rebuilds what a caller would hear, checking the protocol as it goes. */
export function heard(messages: Outbound[]): string[] {
  const lines: string[] = [];
  let role: Role | undefined;
  let line = "";
  for (const message of messages) {
    if (message.type === "config") {
      if (line) throw new Error("Voice changed in the middle of a speech");
      role = NAMES.get(message.language.voice);
    } else if (message.type === "text") {
      line += message.token;
      if (message.last) {
        lines.push(`${role}: ${line.trim()}`);
        line = "";
      }
    }
  }
  return lines;
}

export function start(brain: Brain, options: Partial<CallOptions> = {}) {
  const sent: Outbound[] = [];
  const call = new CourtCall({
    send: (message) => sent.push(message),
    brain,
    ...options,
    timing: { msPerChar: 0, settleMs: 10, silenceMs: 60_000, careSilenceMs: 60_000, answerMs: 40, ...options.timing },
  });
  call.open();
  const say = (text: string) => call.handle({ type: "prompt", voicePrompt: text, last: true });
  return { call, sent, say };
}
