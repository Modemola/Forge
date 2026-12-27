// Everyone and everything that can appear in court. Bodies are pictures made
// once by tools/render.mjs. Faces are drawn live on top, so they can act.
import { FACES } from "./faces.js";

const at = (name) => new URL(`./${name}.webp`, import.meta.url).href;
const G = (id, stops, box = 'cx=".42" cy=".3" r=".8"') => `<radialGradient id="${id}" ${box}>${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</radialGradient>`;
let count = 0;

/** Eyes with lids that match the body, brows, and a mouth with teeth and a tongue. */
function face(kind, lid) {
  const [x, y, unit] = FACES[kind];
  const id = `f${count++}`;
  const eye = (cx, side) => `<g transform="translate(${cx} 0)"><g class="eye"><ellipse cy="1.5" rx="21" ry="25" fill="#1a0820" opacity=".26"/><g clip-path="url(#${id}c)">
<ellipse rx="19" ry="23" fill="url(#${id}w)"/><g class="pupil"><circle cx="${side}" cy="2" r="12.5" fill="url(#${id}i)"/><circle cx="${side}" cy="2" r="7" fill="#14050f"/><circle cx="${side + 4}" cy="-4" r="4.2" fill="#fff"/><circle cx="${side - 4}" cy="7" r="1.9" fill="#fff" opacity=".75"/></g>
<g class="lid"><path d="M-24 -70H24V-22Q0 -11 -24 -22Z" fill="${lid}"/><path d="M-24 -22Q0 -11 24 -22" fill="none" stroke="#1a0820" stroke-width="3.4" opacity=".72"/></g></g></g></g>`;
  return `<svg class="face" viewBox="-60 -62 120 142" aria-hidden="true" style="left:${x}%;top:${y}%;width:${(unit * 120).toFixed(1)}%"><defs>
${G(`${id}w`, [[0, "#fff"], [0.62, "#fbf7f4"], [1, "#b9acc4"]])}${G(`${id}i`, [[0, "#b4743c"], [0.75, "#5b2c16"], [1, "#2a1008"]], 'cx=".5" cy=".75" r=".7"')}${G(`${id}m`, [[0, "#3d0612"], [1, "#7d1024"]], 'cx=".5" cy=".2" r=".9"')}
<linearGradient id="${id}b" x2="0" y2="1"><stop stop-color="#5a3a62"/><stop offset=".5" stop-color="#2a1233"/></linearGradient>
<clipPath id="${id}c"><ellipse rx="19" ry="23"/></clipPath><clipPath id="${id}t"><path d="M-23 38Q0 44 23 38Q23 68 0 68Q-23 68 -23 38Z"/></clipPath></defs>
<g class="eyes">${eye(-26, 2)}${eye(26, -2)}</g>
<g class="brow left"><path d="M-46 -34Q-30 -44 -12 -36Q-30 -34 -44 -28Z" fill="url(#${id}b)" stroke="url(#${id}b)" stroke-width="5" stroke-linejoin="round"/></g><g class="brow right"><path d="M46 -34Q30 -44 12 -36Q30 -34 44 -28Z" fill="url(#${id}b)" stroke="url(#${id}b)" stroke-width="5" stroke-linejoin="round"/></g>
<g class="shut"><path d="M-19 45Q0 60 19 45" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".28" transform="translate(0 3)"/><path d="M-19 45Q0 60 19 45" fill="none" stroke="#2a0a18" stroke-width="5.5" stroke-linecap="round"/></g>
<g class="open"><path d="M-23 38Q0 44 23 38Q23 68 0 68Q-23 68 -23 38Z" fill="url(#${id}m)" stroke="#2a0a18" stroke-width="4" stroke-linejoin="round"/><g clip-path="url(#${id}t)"><rect x="-17" y="35" width="34" height="11" rx="4" fill="#fffaf2"/><ellipse cy="67" rx="14" ry="9" fill="#ff6f7d"/><ellipse cx="-3" cy="63" rx="6" ry="2.4" fill="#ffb0b6" opacity=".8"/></g></g></svg>`;
}

const picture = (name, w, h) => `<img class="body" src="${at(name)}" width="${w}" height="${h}" alt="" decoding="async" draggable="false">`;

/** What to listen for, and the colour of the eyelids. */
const THINGS = {
  clock: [/\b(alarm|clock|watch)\b/i, "#e9e2d4"],
  generator: [/\b(generator|gen|i better pass)\b/i, "#c41f33"],
  phone: [/\b(phone|battery|autocorrect|iphone|android|app|whatsapp|charger|tablet)\b/i, "#3fb0d8"],
  printer: [/\b(printer|scanner|photocopier|ink)\b/i, "#3558d8"],
  cat: [/\b(cat|cats|kitten)\b/i, "#d96c1a"],
  toilet: [/\b(toilets?|loo|latrine|restroom)\b/i, "#e4dccd"],
  umbrella: [/\b(umbrella)\b/i, "#7a40d4"],
  plant: [/\b(plants?|flowers?|cactus|gerald)\b/i, "#c0541f"],
  sock: [/\b(socks?|stockings?)\b/i, "#e4dccd"],
  slipper: [/\b(slippers?|sandals?|flip.?flops?|bathroom slippers)\b/i, "#3558d8"],
  shoe: [/\b(shoes?|boots?|sneakers?|trainers?|heels?)\b/i, "#c41f33"],
  mirror: [/\b(mirror)\b/i, "#86cbe2"],
  dumbbell: [/\b(gym|dumb.?bells?|exercise|membership)\b/i, "#cfc8da"],
  calendar: [/\b(mondays?|tuesdays?|calendar|january)\b/i, "#e4dccd"],
  traffic: [/\b(traffic|go.?slow)\b/i, "#e08a00"],
  router: [/\b(wi.?fi|router|internet|network|broadband)\b/i, "#dcd4c6"],
  kettle: [/\b(kettle|teapot)\b/i, "#a29db4"],
  toaster: [/\b(toaster|toast)\b/i, "#3fb0d8"],
  mug: [/\b(mugs?|cup|coffee|tea)\b/i, "#c41f33"],
  pillow: [/\b(sleep|pillow|snor\w+)\b/i, "#b9ccf4"],
  bowl: [/\b(garri|gari|rice|jollof|soup|bowl|beans)\b/i, "#228046"],
  chair: [/\b(chairs?|stool)\b/i, "#df6f1c"],
  car: [/\b(car|taxi|danfo)\b/i, "#e08a00"],
  bulb: [/\b(lights?|bulb|nepa|electricity|lamp)\b/i, "#eabf4c"],
  fan: [/\b(fan)\b/i, "#3558d8"],
  fridge: [/\b(fridge|freezer|refrigerator)\b/i, "#3fb0d8"],
  envelope: [/\b(emails?|letters?|messages?|bills?|invoice)\b/i, "#e4dccd"],
  knee: [/\b(knees?|legs?)\b/i, "#965128"],
  money: [/\b(money|wallet|salary|rent|naira)\b/i, "#7d4325"],
  mosquito: [/\b(mosquito(?:es)?|fly|flies)\b/i, "#6a30c4"],
  box: [/$^/, "#ab7034"],
};

/** The first thing a sentence mentions that the court can draw. */
export function detect(text) {
  let best = null;
  for (const [kind, [pattern]] of Object.entries(THINGS)) {
    const at = pattern.exec(text)?.index;
    if (at !== undefined && (!best || at < best.at)) best = { kind, at };
  }
  return best?.kind ?? null;
}

/** What to paint on the box when nobody has drawn the thing. */
export function nameOf(text) {
  const said = /\b(?:sue|suing|against|call|calling|my)\s+(?:my |the |a |an |this |all |our )?([^.,!?;]{2,40})/i.exec(text)?.[1] ?? "";
  const words = said.split(/\s+(?:because|for|that|which|who|when|it|is|to|and)\b/i)[0].trim().split(/\s+/).slice(0, 3);
  // The last words say what it is, so a long name loses its first ones.
  while (words.length > 1 && words.join(" ").length > 17) words.shift();
  return words.join(" ").slice(0, 17);
}

export function thing(kind) {
  const known = Object.hasOwn(THINGS, kind) ? kind : "box";
  return picture(known, 680, 562) + face(known, THINGS[known][1]);
}
export const judge = () => `${picture("judge", 760, 696)}${face("judge", "#8c4a2a")}<img class="gavel" src="${at("gavel")}" alt="" draggable="false">`;
export const clerk = () => picture("clerk", 540, 641) + face("clerk", "#a9602f");

/** Resolves once a body can be shown without a gap, or after a moment on a bad network. */
export const ready = (node) => Promise.race([node.querySelector(".body")?.decode().catch(() => {}), new Promise((next) => setTimeout(next, 1500))]);

export const LINES = {
  generator: ["A generator", "I will rest when the fuel finish.", "my neighbour's generator"],
  clock: ["An alarm clock", "I sang my song, and you smacked my head seven times.", "my alarm clock"],
  cat: ["A cat", "You are not feeding me. You are paying a toll.", "my cat"],
  printer: ["A printer", "Black is just a rumor without blue.", "my printer"],
  sock: ["A sock", "We do not vanish. We flee.", "my socks"],
  umbrella: ["An umbrella", "I am built for a gentle mist, Your Honor, not a deluge.", "my umbrella"],
  mirror: ["A mirror", "I am a reflection, not a beautician.", "my mirror"],
  bowl: ["Garri", "I sweet inside water, but you just swallow me whole like medicine.", "garri"],
  dumbbell: ["A gym membership", "You pay me to hold a locker you never use.", "my gym membership"],
  calendar: ["Mondays", "I was printed on every calendar in your house.", "Mondays"],
};
export const KINDS = Object.keys(THINGS);
