import { isRole, type Role } from "./cast.ts";

export const DIRECTIVES = ["HOLD", "CARE", "RESUME"] as const;
export type Directive = (typeof DIRECTIVES)[number];

export type StageEvent =
  | { kind: "speaker"; role: Role }
  | { kind: "directive"; name: Directive }
  | { kind: "text"; text: string };

/**
 * Splits streamed model output such as "@JUDGE Silence. @DEFENDANT He hit me."
 * into speaker changes and text. A marker may be cut anywhere between chunks,
 * so text from an "@" onwards is held back until the word after it is complete.
 */
export class StageParser {
  #buffer = "";

  push(chunk: string): StageEvent[] {
    this.#buffer += chunk;
    return this.#drain(false);
  }

  flush(): StageEvent[] {
    return this.#drain(true);
  }

  #drain(final: boolean): StageEvent[] {
    const events: StageEvent[] = [];
    while (this.#buffer) {
      const at = this.#buffer.indexOf("@");
      if (at !== 0) {
        const end = at === -1 ? this.#buffer.length : at;
        this.#text(events, this.#buffer.slice(0, end));
        this.#buffer = this.#buffer.slice(end);
        continue;
      }
      const word = /^@([A-Z]*)/.exec(this.#buffer)![1]!;
      if (word.length + 1 === this.#buffer.length && !final) break;

      if (isRole(word)) events.push({ kind: "speaker", role: word });
      else if ((DIRECTIVES as readonly string[]).includes(word))
        events.push({ kind: "directive", name: word as Directive });
      else {
        // Not one of ours: speak the word, drop the symbol.
        this.#text(events, word);
        this.#buffer = this.#buffer.slice(word.length + 1);
        continue;
      }
      this.#buffer = this.#buffer.slice(word.length + 1).replace(/^:/, "");
    }
    return events;
  }

  #text(events: StageEvent[], raw: string): void {
    const text = raw.replace(/[*_#]/g, "").replace(/\s+/g, " ");
    if (text) events.push({ kind: "text", text });
  }
}
