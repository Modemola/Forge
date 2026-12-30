import { isRole, ROLES, type Role } from "./cast.ts";

export const DIRECTIVES = ["HOLD", "CARE", "RESUME"] as const;
export type Directive = (typeof DIRECTIVES)[number];

/** Where the writer wants the gallery to react. */
export const REACTIONS = ["LAUGH", "GASP", "CHEER", "GROAN"] as const;
export type Reaction = (typeof REACTIONS)[number];

export type StageEvent =
  | { kind: "speaker"; role: Role }
  | { kind: "directive"; name: Directive }
  | { kind: "reaction"; name: Reaction }
  | { kind: "text"; text: string }
  /** The writer's private note. Remembered, but never spoken. */
  | { kind: "note"; text: string };

/**
 * Splits streamed model output such as "@JUDGE Silence. @DEFENDANT He hit me."
 * into speaker changes and text. A marker may be cut anywhere between chunks,
 * so text from an "@" onwards is held back until the word after it is complete.
 */
export class StageParser {
  #buffer = "";
  #note = false;
  /** A stage cue in brackets that has not finished arriving. */
  #cue = "";
  /** The start of a line, kept until its first word is complete. */
  #line = "\n";

  push(chunk: string): StageEvent[] {
    // Some writers use bold text for the speaker.
    const whole = (this.#cue + chunk.replace(/[*_#]/g, "")).replace(BRACKETED, "@$1 ");
    this.#cue = /\[[A-Z]{0,5}$/.exec(whole)?.[0] ?? "";
    const text = this.#line + whole.slice(0, whole.length - this.#cue.length);
    const start = /\n\s*\p{L}*$/u.exec(text)?.index ?? text.length;
    this.#line = text.slice(start);
    this.#buffer += addMissingMarkers(text.slice(0, start));
    return this.#drain(false);
  }

  flush(): StageEvent[] {
    this.#buffer += addMissingMarkers(this.#line + this.#cue);
    this.#line = this.#cue = "";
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
      const word = /^@(\p{L}*)/u.exec(this.#buffer)![1]!;
      const name = tidy(word);
      if (word.length + 1 === this.#buffer.length && !final) break;

      if ((REACTIONS as readonly string[]).includes(name)) {
        if (!this.#note) events.push({ kind: "reaction", name: name as Reaction });
        this.#buffer = this.#buffer.slice(word.length + 1).replace(/^[:.!]+/, "");
        continue;
      }
      // "No @HOLD needed" inside a note is a thought, not an order.
      if (this.#note && name === "HOLD") {
        const next = /^@\p{L}+\s*(\S?)/u.exec(this.#buffer)![1]!;
        if (!next && !final) break;
        if (/\p{L}/u.test(next)) {
          this.#buffer = this.#buffer.slice(word.length + 1);
          continue;
        }
      }
      const known = isRole(name) || (DIRECTIVES as readonly string[]).includes(name);
      if (known || name === "NOTE") this.#note = !known;
      if (this.#note) {
        this.#buffer = this.#buffer.slice(word.length + 1);
        continue;
      }
      if (isRole(name)) events.push({ kind: "speaker", role: name });
      else if ((DIRECTIVES as readonly string[]).includes(name))
        events.push({ kind: "directive", name: name as Directive });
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
    const text = raw.replace(/\s+/g, " ");
    if (text) events.push({ kind: this.#note ? "note" : "text", text });
  }
}

const plain = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();

/** Writers sometimes misspell a marker, as in "@JUDGESS" or "@NOTES", and it must not be read out. */
function tidy(word: string): string {
  const name = plain(word);
  if (word !== word.toUpperCase() || isRole(name)) return name;
  const near = (extra: number) => (marker: string) => name.startsWith(marker.slice(0, 4)) && name.length <= marker.length + extra;
  return DIRECTIVES.find(near(1)) ?? [...ROLES, "NOTE", ...REACTIONS].find(near(3)) ?? name;
}

/** Writers sometimes put the cue in brackets, where it would be read out. */
const BRACKETED = /\[(LAUGH|GASP|CHEER|GROAN)\]/g;

/** Models sometimes forget the "@" on a line such as "DEFENDANT He hit me." */
function addMissingMarkers(text: string): string {
  return text.replace(/(\n\s*)([A-Z]{4}\p{L}*)/gu, (whole, space: string, word: string) =>
    isRole(plain(word)) || word === "NOTE" || (REACTIONS as readonly string[]).includes(word) ? `${space}@${word}` : whole,
  );
}
