// Chooses who speaks for whom from the voices a device happens to have.

// Apple lists joke voices and thirty-year-old robots beside its good ones.
const NEVER = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Eddy|Flo|Fred|Good News|Grandma|Grandpa|Jester|Junior|Kathy|Organ|Ralph|Reed|Rocko|Sandy|Shelley|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;
const BETTER = /premium|enhanced|natural|neural|siri/i;

// The best fit first. The pitch and pace suit a voice of the character's own.
// When two characters have to share a voice, `apart` is the pitch that tells them apart.
const PARTS = {
  JUDGE: { names: /Daniel|Arthur|Oliver|Gordon|Ryan|UK English Male|Guy/, pitch: 0.82, rate: 0.95, apart: 0.7 },
  CLERK: { names: /Nigeria|Moira|Karen|Serena|Sonia|UK English Female|Samantha/, pitch: 1.06, rate: 1.06, apart: 1.35 },
  DEFENDANT: { names: /Rishi|Aaron|Evan|Tom|Eric|US English|Samantha/, pitch: 1.12, rate: 1.06, apart: 1.2 },
  WITNESS: { names: /Tessa|Nicky|Allison|Ava|Catherine|Martha|Aria/, pitch: 1, rate: 1.08, apart: 0.95 },
};
// A stage direction such as [sighs] changes how the line is said, as [pitch, rate].
const DELIVERY = { angry: [0.94, 1.1], shock: [1.16, 1.12], smug: [0.95, 0.92], sad: [0.9, 0.84] };

/** The better recording of a voice is still the same person. */
const person = (voice) => (voice.name ?? "").replace(/\s*\((enhanced|premium)\)/i, "");

const synth = globalThis.speechSynthesis;
// Some browsers only load their voices once asked.
synth?.getVoices();

/** Gives each part a voice of its own, as far as they go round. */
export function castVoices(all) {
  const english = all.filter((v) => /^en/i.test(v.lang));
  const good = english.filter((v) => !NEVER.test(v.name ?? ""));
  const pool = [...(good.length ? good : english)].sort((a, b) => BETTER.test(b.name) - BETTER.test(a.name));
  const taken = new Set();
  const cast = {};
  for (const suited of [true, false]) {
    for (const [role, part] of Object.entries(PARTS)) {
      const voice = !cast[role] && pool.find((v) => !taken.has(person(v)) && (!suited || part.names.test(v.name)));
      if (voice) taken.add(person(voice)), (cast[role] = { voice, pitch: part.pitch, rate: part.rate });
    }
  }
  for (const [role, part] of Object.entries(PARTS)) cast[role] ??= { voice: pool[0] ?? null, pitch: part.apart, rate: part.rate };
  return cast;
}

/** Everything a line needs to be said in character. */
export function speechFor(role, words, mood = "") {
  const speech = new SpeechSynthesisUtterance(words);
  const { voice, pitch, rate } = castVoices(synth.getVoices())[role];
  const [higher, faster] = DELIVERY[mood] ?? [1, 1];
  if (voice) {
    speech.voice = voice;
    speech.lang = voice.lang;
  }
  speech.pitch = pitch * higher;
  speech.rate = rate * faster;
  return speech;
}
