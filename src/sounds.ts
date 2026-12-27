import { readFileSync } from "node:fs";

/** The courtroom you hear. The files are made by tools/sounds.ts, so nothing needs a licence. */
const NAMES = ["gavel", "order", "murmur", "door", "papers", "laugh", "chuckle", "gasp", "cheer", "groan"] as const;
export type Sound = (typeof NAMES)[number];

const each = <T>(make: (name: Sound) => T) => Object.fromEntries(NAMES.map((name) => [name, make(name)])) as Record<Sound, T>;

export const SOUNDS = each((name) => readFileSync(new URL(`./sounds/${name}.wav`, import.meta.url)));

/** How long each one lasts, so the court knows when it is quiet again. */
export const SOUND_MS = each((name) => {
  const file = SOUNDS[name];
  return Math.round(((file.length - 44) / file.readUInt32LE(28)) * 1000);
});
