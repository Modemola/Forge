import { writeFileSync } from "node:fs";

/**
 * Makes src/sounds/*.wav: npm run sounds
 *
 * The courtroom you hear. Every sound is worked out here, including the crowd,
 * whose voices are built from a buzz, some breath and the shape of a mouth, so
 * nothing needs a licence. A phone line only carries 300 to 3400 Hz, so that is
 * where the sounds live.
 */
const RATE = 16_000;
const TAU = Math.PI * 2;

/** The same numbers every time, so that making the files again changes nothing. */
function dice(seed: number): (low?: number, high?: number) => number {
  let state = seed;
  return (low = 0, high = 1) => {
    state = (state * 48_271) % 2_147_483_647;
    return low + (state / 2_147_483_647) * (high - low);
  };
}

type Mouth = readonly [number, number, number];
const AH: Mouth = [760, 1250, 2600];
const EH: Mouth = [580, 1750, 2500];
const OH: Mouth = [480, 880, 2450];
const EE: Mouth = [330, 2150, 2900];
const UH: Mouth = [620, 1150, 2450];

type Sung = {
  /** Seconds. */
  at: number;
  length: number;
  /** Pitch at a point from 0 to 1. */
  pitch: (along: number) => number;
  mouth: Mouth;
  /** Where the mouth ends up, for sounds that slide. */
  to?: Mouth;
  loud: number;
  /** 0 is all voice, and 1 is all air. */
  breath?: number;
  attack?: number;
  /** Bigger bodies have lower mouths. */
  size?: number;
};

/** One person making one sound. */
function sing(out: Float32Array, random: ReturnType<typeof dice>, sung: Sung): void {
  const { at, length, pitch, mouth, to = mouth, loud, breath = 0.15, attack = 0.03, size = 1 } = sung;
  const count = Math.floor(length * RATE);
  const start = Math.floor(at * RATE);
  let phase = random();
  const memory = [0, 0, 0, 0, 0, 0];
  let before = 0;
  for (let i = 0; i < count && start + i < out.length; i++) {
    const along = i / count;
    phase += (pitch(along) * (1 + 0.012 * Math.sin((i / RATE) * TAU * 5.5))) / RATE;
    phase -= Math.floor(phase);
    // Vocal cords open slowly and snap shut.
    const cords = phase < 0.6 ? Math.sin((phase / 0.6) * Math.PI) ** 2 * (phase / 0.6) : 0;
    const buzz = (cords - before) * 6;
    before = cords;
    const source = buzz * (1 - breath) + random(-1, 1) * breath * 0.55;
    let sound = 0;
    for (let f = 0; f < 3; f++) {
      const hz = (mouth[f]! + (to[f]! - mouth[f]!) * along) / size;
      const width = [90, 120, 190][f]!;
      const r = Math.exp((-Math.PI * width) / RATE);
      const y = source * (1 - r) * 2 + 2 * r * Math.cos((TAU * hz) / RATE) * memory[f * 2]! - r * r * memory[f * 2 + 1]!;
      memory[f * 2 + 1] = memory[f * 2]!;
      memory[f * 2] = y;
      // Neighbouring tones push in opposite directions, or a hole opens between them.
      sound += y * [1, -0.75, 0.4][f]!;
    }
    const shape = Math.min(1, along * length / attack, ((1 - along) * length) / Math.min(0.09, length / 2));
    out[start + i]! += sound * loud * shape;
  }
}

/** Reflections from a high ceiling and wooden walls. */
function room(dry: Float32Array, wet = 0.32, seconds = 0.5): Float32Array {
  const out = new Float32Array(dry.length + Math.floor(seconds * RATE));
  for (const [ms, k] of [[29.7, 0.77], [37.1, 0.74], [41.1, 0.72], [43.7, 0.7]] as const) {
    const gap = Math.floor((ms / 1000) * RATE);
    const line = new Float32Array(gap);
    let soft = 0;
    for (let i = 0; i < out.length; i++) {
      const echo = line[i % gap]!;
      soft += (echo - soft) * 0.55;
      line[i % gap] = (dry[i] ?? 0) + soft * k;
      out[i]! += echo * wet * 0.5;
    }
  }
  dry.forEach((s, i) => (out[i]! += s));
  return out;
}

/** Sets the loudest moment, and rounds off peaks instead of clipping them. */
function level(samples: Float32Array, peak: number): Float32Array {
  let last = 0;
  let base = 0;
  // Rumble only muddies a phone speaker.
  const clean = samples.map((s) => ((base = s - last + 0.955 * base), (last = s), base));
  const sizes = clean.map(Math.abs).sort();
  const top = sizes[Math.floor(sizes.length * 0.998)] || 1;
  const fade = 0.04 * RATE;
  return clean.map((s, i) => Math.tanh((s / top) * 1.1) * peak * Math.min(1, (clean.length - i) / fade));
}

const seconds = (length: number) => new Float32Array(Math.floor(length * RATE));

type Person = { pitch: number; size: number; near: number; mouth: Mouth };
function gallery(random: ReturnType<typeof dice>, count: number): Person[] {
  return Array.from({ length: count }, (_, i) => {
    const low = i % 2 === 0;
    return {
      pitch: low ? random(105, 165) : random(190, 275),
      size: low ? random(1, 1.1) : random(0.84, 0.95),
      near: i < 3 ? 1 : random(0.22, 0.6),
      mouth: [AH, EH, UH, AH][i % 4]!,
    };
  });
}

/** A knock on wood: a click, then low tones that die at once. */
function knock(out: Float32Array, random: ReturnType<typeof dice>, at: number, loud: number): void {
  const start = Math.floor(at * RATE);
  for (let i = 0; start + i < out.length && i < RATE * 0.4; i++) {
    const t = i / RATE;
    let s = t < 0.004 ? random(-1, 1) * 0.9 : 0;
    for (const [hz, size, die] of [[205, 0.7, 26], [342, 1, 34], [788, 0.6, 52], [1310, 0.35, 75], [2140, 0.2, 110]] as const) s += Math.sin(TAU * hz * t) * size * Math.exp(-t * die);
    out[start + i]! += s * loud;
  }
}

function gavel(): Float32Array {
  const out = seconds(0.75);
  const random = dice(11);
  knock(out, random, 0, 0.8);
  knock(out, random, 0.3, 1);
  return level(room(out, 0.4, 0.45), 0.85);
}

/** People shifting and muttering. Nobody says a word that can be made out. */
function chatter(out: Float32Array, seed: number, people: number, until: number): void {
  const random = dice(seed);
  for (const person of gallery(random, people)) {
    for (let at = random(0, 0.4); at < until; ) {
      const length = random(0.07, 0.2);
      const [mouth, to] = [[AH, EH], [UH, OH], [EH, EE], [OH, AH], [EE, UH]][Math.floor(random(0, 4.99))]!;
      const lift = random(0.92, 1.15);
      sing(out, random, { at, length, mouth: mouth!, to, size: person.size, loud: person.near * random(0.4, 1), pitch: (a) => person.pitch * lift * (1.04 - a * 0.1), breath: 0.25 });
      at += length + (random() < 0.16 ? random(0.2, 0.6) : random(0.01, 0.06));
    }
  }
}

function swell(out: Float32Array, rise: number, fall: number): Float32Array {
  return out.map((s, i) => s * Math.min(1, i / (rise * RATE), (out.length - i) / (fall * RATE)));
}

function murmur(): Float32Array {
  const out = seconds(4.2);
  chatter(out, 23, 13, 4);
  return level(room(swell(out, 0.35, 1), 0.4), 0.3);
}

/** The room is noisy, then the judge arrives. */
function order(): Float32Array {
  const talk = seconds(1.5);
  chatter(talk, 31, 13, 1.4);
  const out = seconds(2.35);
  const quiet = level(swell(talk, 0.12, 0.45), 0.34);
  quiet.forEach((s, i) => (out[i]! += s));
  const random = dice(12);
  for (const [at, loud] of [[1.0, 0.8], [1.3, 0.9], [1.6, 1]] as const) knock(out, random, at, loud * 0.62);
  return level(room(out, 0.35, 0.4), 0.85);
}

/** A big laugh, or a small one from a few people. */
function laugh(seed = 47, people = 13, most = 7, loudness = 0.55): Float32Array {
  const random = dice(seed);
  const out = seconds(most > 5 ? 1.75 : 1.15);
  gallery(random, people).forEach((person, i) => {
    // A few people laugh clearly, and the rest fill the room behind them.
    const lead = i < 3;
    const near = lead ? [1, 0.8, 0.62][i]! : person.near * 0.32;
    const speed = lead ? [5, 5.6, 4.6][i]! : random(4.6, 6);
    const count = lead ? most - i : Math.floor(random(3, most + 1));
    let at = lead ? [0, 0.13, 0.3][i]! : random(0.02, 0.3);
    for (let n = 0; n < count && at < out.length / RATE - 0.15; n++) {
      // Each "ha" starts with air, jumps up in pitch and falls, and the laugh runs out of breath.
      const tired = 1 - n / (count + 1.5);
      const top = person.pitch * (1.55 - n * 0.075) * random(0.96, 1.05);
      sing(out, random, { at, length: 0.05, mouth: person.mouth, size: person.size, loud: near * tired * 0.5, pitch: () => top, breath: 1, attack: 0.01 });
      sing(out, random, { at: at + 0.035, length: 0.44 / speed, mouth: person.mouth, to: UH, size: person.size, loud: near * tired, pitch: (a) => top * (1.08 - a * 0.3), breath: 0.22, attack: 0.012 });
      at += random(0.95, 1.05) / speed;
    }
  });
  return level(room(out, 0.13, 0.35), loudness);
}

/** Air rushing in, and a few people who cannot help themselves. */
function gasp(): Float32Array {
  const random = dice(59);
  const out = seconds(0.95);
  gallery(random, 16).forEach((person, i) => {
    const at = random(0, 0.1);
    sing(out, random, { at, length: random(0.26, 0.4), mouth: UH, to: EH, size: person.size * 0.92, loud: person.near * 1.5, pitch: () => 200, breath: 1, attack: 0.07 });
    if (i % 3 === 0) sing(out, random, { at: at + 0.22, length: random(0.28, 0.45), mouth: OH, to: UH, size: person.size, loud: person.near * 0.75, pitch: (a) => person.pitch * (1.5 - a * 0.35), breath: 0.3, attack: 0.05 });
  });
  return level(room(out), 0.5);
}

/** "Ohhh", going down. */
function groan(): Float32Array {
  const random = dice(67);
  const out = seconds(1.45);
  for (const person of gallery(random, 15)) {
    sing(out, random, { at: random(0, 0.16), length: random(0.85, 1.2), mouth: AH, to: OH, size: person.size, loud: person.near, pitch: (a) => person.pitch * (1.38 - a * 0.52), breath: 0.18, attack: 0.09 });
  }
  return level(room(out), 0.48);
}

/** "Yeah!", going up, with clapping. */
function cheer(): Float32Array {
  const random = dice(73);
  const out = seconds(2.3);
  for (const person of gallery(random, 15)) {
    const at = random(0, 0.2);
    sing(out, random, { at, length: random(0.6, 1.1), mouth: EE, to: AH, size: person.size, loud: person.near, pitch: (a) => person.pitch * (1.45 + Math.sin(a * Math.PI) * 0.5), breath: 0.2, attack: 0.05 });
  }
  for (let hands = 0; hands < 22; hands++) {
    const beat = random(0.17, 0.26);
    const near = hands < 4 ? 1 : random(0.2, 0.55);
    const hz = random(900, 1900);
    for (let at = random(0.15, 0.5); at < 2; at += beat * random(0.9, 1.1)) {
      const start = Math.floor(at * RATE);
      let [a, b] = [0, 0];
      for (let i = 0; i < 0.03 * RATE; i++) {
        const y = random(-1, 1) * Math.exp(-i / (0.004 * RATE)) + 1.7 * Math.cos((TAU * hz) / RATE) * a - 0.74 * b;
        [b, a] = [a, y];
        out[start + i]! += y * near * 0.16 * Math.min(1, (2.2 - at) / 0.8);
      }
    }
  }
  return level(room(out), 0.5);
}

/** A heavy door creaks open, and somebody walks to the stand. */
function door(): Float32Array {
  const random = dice(83);
  const out = seconds(3);
  const memory = [0, 0, 0, 0, 0, 0];
  let phase = 0;
  for (let i = 0; i < 1.15 * RATE; i++) {
    const along = i / (1.15 * RATE);
    // Wood sticks and slips, faster in the middle of the swing.
    phase += (38 + 120 * Math.sin(along * Math.PI) ** 2 + 14 * Math.sin(along * 21)) / RATE;
    const slip = phase >= 1 ? 1 : 0;
    phase -= slip;
    let s = 0;
    [[640, 0.985], [1180, 0.98], [2050, 0.97]].forEach(([hz, r], f) => {
      const y = slip * random(0.6, 1) + 2 * r! * Math.cos((TAU * hz! * (1 + along * 0.18)) / RATE) * memory[f * 2]! - r! * r! * memory[f * 2 + 1]!;
      memory[f * 2 + 1] = memory[f * 2]!;
      memory[f * 2] = y;
      s += y * [0.5, 0.4, 0.25][f]!;
    });
    out[i]! += s * 0.22 * Math.sin(along * Math.PI) ** 0.6;
  }
  [1.3, 1.75, 2.2, 2.62].forEach((at, i) => {
    knock(out, random, at, 0.3 + i * 0.07);
    knock(out, random, at + 0.075, 0.16 + i * 0.04);
  });
  return level(room(out, 0.4), 0.42);
}

/** Papers: soft bursts of high, uneven noise. */
function papers(): Float32Array {
  const random = dice(97);
  const out = seconds(2.6);
  let last = 0;
  for (const [start, length, loud] of [[0, 0.35, 0.5], [0.5, 0.22, 0.35], [0.95, 0.5, 0.55], [1.75, 0.3, 0.4], [2.2, 0.25, 0.3]] as const) {
    for (let i = 0; i < length * RATE; i++) {
      const noise = random(-1, 1);
      const high = noise - last * 0.7;
      last = noise;
      const crackle = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.0065) * Math.sin(i * 0.0023));
      out[Math.floor(start * RATE) + i]! += loud * high * Math.sin((Math.PI * i) / (length * RATE)) * crackle;
    }
  }
  return level(out, 0.24);
}

function wav(samples: Float32Array): Buffer {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return data;
}

const MADE = { gavel: gavel(), order: order(), murmur: murmur(), door: door(), papers: papers(), laugh: laugh(), chuckle: laugh(53, 6, 4, 0.36), gasp: gasp(), cheer: cheer(), groan: groan() };
for (const [name, samples] of Object.entries(MADE)) writeFileSync(new URL(`../src/sounds/${name}.wav`, import.meta.url), wav(samples));
