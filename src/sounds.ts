/** Sound effects, made from scratch here so that nothing needs a licence. */
const RATE = 8_000;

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

/** Wood on wood: a few low tones and a click that die away quickly. */
function gavel(): Float32Array {
  const out = new Float32Array(RATE * 0.9);
  for (const start of [0, 0.34]) {
    for (let i = Math.floor(start * RATE); i < out.length; i++) {
      const t = i / RATE - start;
      const tone = Math.sin(2 * Math.PI * 310 * t) + 0.6 * Math.sin(2 * Math.PI * 745 * t) + 0.3 * Math.sin(2 * Math.PI * 1240 * t);
      const click = t < 0.006 ? Math.random() * 2 - 1 : 0;
      out[i] = out[i]! + 0.4 * tone * Math.exp(-t * 32) + 0.4 * click;
    }
  }
  return out;
}

/** Papers: soft bursts of high, uneven noise. */
function papers(): Float32Array {
  const out = new Float32Array(RATE * 2.6);
  let last = 0;
  for (const [start, length, loudness] of [[0, 0.35, 0.5], [0.5, 0.22, 0.35], [0.95, 0.5, 0.55], [1.75, 0.3, 0.4], [2.2, 0.25, 0.3]] as const) {
    for (let i = 0; i < length * RATE; i++) {
      const noise = Math.random() * 2 - 1;
      const high = noise - last;
      last = noise;
      const shape = Math.sin((Math.PI * i) / (length * RATE));
      const crackle = 0.4 + 0.6 * Math.abs(Math.sin(i * 0.013) * Math.sin(i * 0.0047));
      out[Math.floor(start * RATE) + i] = 0.35 * loudness * high * shape * crackle;
    }
  }
  return out;
}

export const SOUNDS = { gavel: wav(gavel()), papers: wav(papers()) };
export type Sound = keyof typeof SOUNDS;
