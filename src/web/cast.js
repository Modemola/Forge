// Everyone and everything that can appear in court, drawn in code so that each
// one weighs a few hundred bytes and stays sharp at any size.
const INK = "#2a1233";
const R = (x, y, w, h, r, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const C = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const E = (x, y, rx, ry, fill) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const P = (d, fill = "none") => `<path d="${d}" fill="${fill}"/>`;
/** A flat patch of paint with no outline, for shine and shadow. */
const Q = (d, fill) => `<path d="${d}" fill="${fill}" stroke="none"/>`;

const face = (x, y, s = 1) => `<g class="face" transform="translate(${x} ${y}) scale(${s})">
<g class="eyes">${E(-27, 0, 18, 22, "#fff")}${E(27, 0, 18, 22, "#fff")}<g class="pupils" stroke="none">${C(-24, 3, 9, INK)}${C(30, 3, 9, INK)}${C(-21, -1, 3, "#fff")}${C(33, -1, 3, "#fff")}</g></g>
<g class="brow left">${P("M-46 -34h34")}</g><g class="brow right">${P("M12 -34h34")}</g>
<g class="shut">${P("M-20 42q20 14 40 0")}</g><g class="open">${E(0, 48, 22, 18, "#7a0f22")}${Q("M-13 57q13 -14 26 0q-13 9 -26 0", "#ff7d86")}</g></g>`;

const arms = (left, right, y) =>
  `<g class="arm left">${P(`M${left} ${y}q-46 6 -44 52`)}${C(left - 44, y + 60, 14, "#fff")}</g><g class="arm right">${P(`M${right} ${y}q46 6 44 52`)}${C(right + 44, y + 60, 14, "#fff")}</g>`;

const THINGS = {
  clock: [/\b(alarm|clock|watch)\b/i, () =>
    P("M92 296l-20 22M208 296l20 22") + C(88, 74, 34, "#ffc933") + C(212, 74, 34, "#ffc933") + P("M150 62v-26M132 34h36") + C(150, 190, 118, "#e0303a") + C(150, 190, 92, "#fff") +
    P("M150 112v12M150 256v12M72 190h10M218 190h10") + face(150, 178) + arms(36, 264, 190)],
  generator: [/\b(generator|gen|i better pass)\b/i, () =>
    R(58, 286, 38, 30, 8, INK) + R(204, 286, 38, 30, 8, INK) + P("M40 110v-34h220v34") + R(34, 104, 232, 184, 18, "#e0303a") + R(60, 66, 96, 44, 10, "#ffc933") + E(108, 64, 18, 8, INK) +
    P("M252 128h30v-44") + `<g class="puff">${C(284, 62, 13, "#e9e4ee")}${C(296, 38, 9, "#e9e4ee")}</g>` + face(142, 172) + P("M66 262h66M66 274h66") + C(222, 256, 15, "#ffc933") + arms(34, 266, 200)],
  phone: [/\b(phone|battery|autocorrect|iphone|android|app|whatsapp|charger|tablet)\b/i, () =>
    R(70, 26, 160, 288, 30, INK) + R(84, 50, 132, 232, 12, "#6fd3f2") + R(168, 62, 36, 18, 5, "#fff") + Q("M172 66h7v10h-7z", "#e0303a") + R(128, 292, 44, 6, 3, "#fff") + face(150, 160) + arms(70, 230, 176)],
  printer: [/\b(printer|scanner|photocopier|ink)\b/i, () =>
    R(88, 30, 124, 84, 6, "#fff") + P("M108 54h84M108 74h60") + R(28, 104, 244, 150, 22, "#5a7cf0") + R(66, 236, 168, 26, 8, INK) + `<g class="paper">${P("M84 250h132l12 62h-156z", "#fff")}</g>` + C(244, 130, 9, "#ffc933") + face(150, 164) + arms(28, 272, 176)],
  cat: [/\b(cat|cats|kitten)\b/i, () =>
    `<g class="tail">${P("M226 268q66 -14 44 -84")}</g>` + E(150, 252, 86, 66, "#f28c28") + P("M74 92l-6 -72 58 34M226 92l6 -72 -58 34", "#f28c28") + E(150, 132, 94, 82, "#f28c28") + Q("M138 54h24l-12 32zM106 62h16l2 24zM194 62h-16l-2 24z", "#c8590f") + face(150, 122) + P("M54 142l-34 -8M54 158l-34 6M246 142l34 -8M246 158l34 6") + E(112, 308, 26, 13, "#fff") + E(188, 308, 26, 13, "#fff")],
  toilet: [/\b(toilets?|loo|latrine|restroom)\b/i, () =>
    R(80, 26, 140, 112, 14, "#fff") + P("M196 54h26") + P("M108 262h84l14 54h-112z", "#fff") + P("M52 160h196q0 108 -98 108t-98 -108z", "#fff") + E(150, 160, 100, 26, "#6fd3f2") + face(150, 82, 0.9) + arms(58, 242, 196)],
  umbrella: [/\b(umbrella)\b/i, () =>
    P("M150 150v128q0 30 -28 30t-26 -24") + P("M18 158q12 -132 132 -136t132 136q-22 -22 -44 0q-22 -22 -44 0q-22 -22 -44 0q-22 -22 -44 0q-22 -22 -44 0q-22 -22 -44 0z", "#7a3fd0") + P("M150 22v-12") + Q("M54 118q18 -62 70 -76q-34 34 -42 84z", "#a97cf0") + face(150, 96, 0.95) + arms(142, 158, 214)],
  plant: [/\b(plants?|flowers?|cactus|gerald)\b/i, () =>
    P("M150 176q-6 -70 0 -120M150 130q-70 6 -82 -58q70 -8 82 58M150 112q66 0 84 -62q-72 -6 -84 62M150 70q-34 -20 -22 -56q38 14 22 56", "#2f9e55") + R(62, 168, 176, 38, 10, "#f28c28") + P("M76 206h148l-20 110h-108z", "#f28c28") + face(150, 244, 0.86) + arms(80, 220, 232)],
  sock: [/\b(socks?|stockings?)\b/i, () =>
    P("M84 28h112v150q0 24 26 38q50 26 36 66q-12 32 -66 24l-74 -20q-34 -12 -34 -50z", "#fff") + P("M84 28h112v44h-112z", "#e0303a") + Q("M88 92h104v18h-104zM88 126h104v18h-104z", "#5a7cf0") + P("M258 268q-34 -14 -44 34M84 28h112v150q0 24 26 38q50 26 36 66q-12 32 -66 24l-74 -20q-34 -12 -34 -50z") + face(142, 186, 0.86) + arms(84, 200, 176)],
  slipper: [/\b(slippers?|sandals?|flip.?flops?|bathroom slippers)\b/i, () =>
    P("M92 306q-44 -40 -26 -132q-20 -140 84 -148t84 148q18 92 -26 132q-58 22 -116 0z", "#5a7cf0") + P("M150 78l-76 74M150 78l76 74") + C(150, 74, 11, "#ffc933") + face(150, 204) + arms(66, 234, 206)],
  shoe: [/\b(shoes?|boots?|sneakers?|trainers?|heels?)\b/i, () =>
    P("M44 92h92q6 60 66 74q84 18 80 88h-238z", "#e0303a") + R(38, 250, 250, 34, 14, "#fff") + P("M146 120l-24 18M170 142l-22 22M198 156l-16 26") + face(108, 178, 0.86) + arms(44, 268, 206)],
  mirror: [/\b(mirror)\b/i, () =>
    P("M112 286h76l18 30h-112z", "#ffc933") + E(150, 152, 116, 140, "#ffc933") + E(150, 152, 92, 116, "#bfeaf7") + Q("M92 116l52 -62h28l-84 100zM196 60l12 10l-108 130l-6 -14z", "#fff") + face(150, 150) + arms(36, 264, 176)],
  dumbbell: [/\b(gym|dumb.?bells?|exercise|membership)\b/i, () =>
    R(26, 96, 34, 148, 12, INK) + R(240, 96, 34, 148, 12, INK) + R(52, 66, 46, 208, 14, "#5a7cf0") + R(202, 66, 46, 208, 14, "#5a7cf0") + R(90, 120, 120, 100, 18, "#c9c3d4") + face(150, 158, 0.92) + P("M112 274v42M188 274v42M96 316h32M172 316h32")],
  calendar: [/\b(mondays?|tuesdays?|calendar|january)\b/i, () =>
    R(42, 50, 216, 252, 18, "#fff") + P("M42 118v-50q0 -18 18 -18h180q18 0 18 18v50z", "#e0303a") + P("M96 30v42M204 30v42") + Q("M78 240h26v22h-26zM120 240h26v22h-26zM162 240h26v22h-26zM78 270h26v16h-26zM120 270h26v16h-26z", "#d9d2e4") + Q("M204 240h26v22h-26z", "#e0303a") + face(150, 164) + arms(42, 258, 190)],
  traffic: [/\b(traffic|go.?slow)\b/i, () =>
    R(134, 250, 32, 68, 4, INK) + R(74, 18, 152, 244, 30, "#ffc933") + C(150, 66, 32, "#e0303a") + C(150, 216, 30, "#2f9e55") + face(150, 134, 0.92) + arms(74, 226, 160)],
  router: [/\b(wi.?fi|router|internet|network|broadband)\b/i, () =>
    P("M82 178l-26 -132M218 178l26 -132") + C(55, 40, 10, "#e0303a") + C(245, 40, 10, "#e0303a") + `<g class="puff">${P("M118 92q32 -30 64 0M132 114q18 -16 36 0")}</g>` + R(28, 152, 244, 132, 26, "#fff") + Q("M58 256h16v10h-16zM86 256h16v10h-16z", "#2f9e55") + Q("M114 256h16v10h-16z", "#e0303a") + face(150, 200, 0.9) + P("M66 284v26M234 284v26") + arms(28, 272, 200)],
  kettle: [/\b(kettle|teapot)\b/i, () =>
    `<g class="puff">${P("M262 74q-16 -20 0 -36t0 -32")}</g>` + P("M96 84q-4 -58 54 -58t54 58") + P("M218 150l52 -56h-34l-32 32z", "#c9c3d4") + P("M54 300q-12 -210 96 -214t96 214z", "#c9c3d4") + R(44, 288, 212, 26, 10, INK) + C(150, 80, 13, "#e0303a") + Q("M80 236q0 -84 34 -114q-14 50 -10 114z", "#fff") + face(156, 180) + arms(60, 240, 206)],
  toaster: [/\b(toaster|toast)\b/i, () =>
    `<g class="puff">${R(76, 34, 62, 92, 14, "#d18a3c")}${R(162, 24, 62, 100, 14, "#d18a3c")}${Q("M88 48h38v50h-38zM174 38h38v60h-38z", "#ffe9c2")}</g>` + R(30, 104, 240, 184, 40, "#6fd3f2") + R(44, 282, 40, 26, 8, INK) + R(216, 282, 40, 26, 8, INK) + P("M250 150v60") + R(236, 160, 30, 18, 6, "#e0303a") + Q("M52 150q2 -28 28 -30h20q-26 34 -26 100h-22z", "#c4eefb") + face(146, 186) + arms(30, 270, 206)],
  mug: [/\b(mugs?|cup|coffee|tea)\b/i, () =>
    `<g class="puff">${P("M112 72q-14 -18 0 -32M150 66q-14 -18 0 -32M188 72q-14 -18 0 -32")}</g>` + P("M222 140q62 -10 58 48t-66 46") + P("M62 96h164v176q0 38 -38 38h-88q-38 0 -38 -38z", "#e0303a") + E(144, 96, 82, 20, "#5b2c16") + face(144, 178) + arms(62, 214, 214)],
  pillow: [/\b(sleep|pillow|snor\w+)\b/i, () =>
    P("M36 92q-22 -40 26 -34q88 14 176 0q48 -6 26 34q-20 74 0 148q22 42 -26 36q-88 -16 -176 0q-48 6 -26 -36q20 -74 0 -148z", "#cfe0ff") + Q("M70 92h18v150h-18zM212 92h18v150h-18z", "#9db9f5") + face(150, 156) + P("M218 40h26l-26 26h26") + arms(48, 252, 186)],
  bowl: [/\b(garri|gari|rice|jollof|soup|bowl|beans)\b/i, () =>
    P("M46 146q12 -54 54 -46q14 -40 54 -28q44 -14 58 30q42 -2 44 44z", "#fff3c4") + P("M200 118l58 -88") + E(262, 24, 16, 22, "#c9c3d4") + P("M26 142h248q-4 130 -90 146h-68q-86 -16 -90 -146z", "#2f9e55") + R(106, 286, 88, 26, 8, "#2f9e55") + Q("M48 164h204l-4 16h-196z", "#ffc933") + face(150, 214, 0.9) + arms(42, 258, 204)],
  chair: [/\b(chairs?|stool)\b/i, () =>
    P("M92 226l-20 90M208 226l20 90M112 236v64M188 236v64") + R(70, 20, 160, 180, 26, "#f28c28") + R(46, 190, 208, 46, 18, "#f28c28") + face(150, 96) + arms(70, 230, 122)],
  car: [/\b(car|taxi|danfo)\b/i, () =>
    P("M66 142l28 -84h112l28 84z", "#6fd3f2") + R(24, 136, 252, 128, 30, "#ffc933") + Q("M30 226h240v14h-240z", INK) + C(56, 164, 14, "#fff") + C(244, 164, 14, "#fff") + R(46, 256, 46, 54, 12, INK) + R(208, 256, 46, 54, 12, INK) + face(150, 176, 0.92) + arms(26, 274, 196)],
  bulb: [/\b(lights?|bulb|nepa|electricity|lamp)\b/i, () =>
    P("M98 226q-62 -44 -50 -112q14 -86 102 -90q88 4 102 90q12 68 -50 112z", "#ffe27a") + Q("M80 128q2 -60 54 -76q-26 34 -26 82z", "#fff") + R(100, 224, 100, 26, 8, "#c9c3d4") + R(106, 250, 88, 24, 8, "#c9c3d4") + P("M122 274h56l-10 26h-36z", INK) + face(150, 130) + arms(62, 238, 176)],
  fan: [/\b(fan)\b/i, () =>
    R(138, 236, 24, 62, 4, INK) + E(150, 304, 74, 15, "#5a7cf0") + C(150, 134, 116, "#fff") + `<g class="blades">${P("M150 134q-90 -26 -52 -86q52 -2 52 86q90 -26 90 38q-34 40 -90 -38q12 96 -56 82q-32 -36 56 -82", "#6fd3f2")}</g>` + C(150, 134, 62, "#5a7cf0") + face(150, 126, 0.86)],
  fridge: [/\b(fridge|freezer|refrigerator)\b/i, () =>
    R(62, 14, 176, 296, 24, "#6fd3f2") + P("M62 116h176M212 46v44M212 142v74") + face(140, 176) + Q("M86 38h36v28h-36z", "#ffc933") + arms(62, 238, 194)],
  envelope: [/\b(emails?|letters?|messages?|bills?|invoice)\b/i, () =>
    R(22, 78, 256, 192, 14, "#fff") + P("M24 86l126 92l126 -92") + C(150, 190, 0, INK) + Q("M34 90h232l-116 82z", "#ffd9dc") + P("M24 86l126 92l126 -92") + face(150, 206, 0.84) + C(252, 88, 24, "#e0303a") + arms(24, 276, 200)],
  knee: [/\b(knees?|legs?)\b/i, () =>
    P("M94 18h112q12 90 4 134q-2 46 -14 112l54 20q18 20 -4 30h-138q-14 -90 -16 -152q-8 -60 2 -144z", "#a35d35") + P("M88 18h124l4 62h-130z", "#5a7cf0") + C(152, 158, 60, "#b56b40") + face(152, 146, 0.92) + arms(98, 206, 190)],
  money: [/\b(money|wallet|salary|rent|naira)\b/i, () =>
    R(48, 40, 180, 100, 8, "#8fd9a8") + P("M22 112q0 -26 28 -26h200q28 0 28 26v156q0 28 -28 28h-200q-28 0 -28 -28z", "#8a4b2a") + P("M278 158h-54q-22 0 -22 24t22 24h54z", "#b56b40") + C(228, 182, 8, "#ffc933") + face(112, 184, 0.96) + arms(24, 276, 226)],
  mosquito: [/\b(mosquito(?:es)?|fly|flies)\b/i, () =>
    `<g class="wings">${E(74, 118, 62, 30, "#dff5fb")}${E(226, 118, 62, 30, "#dff5fb")}</g>` + P("M112 238l-58 40l-8 38M128 262l-26 54M188 238l58 40l8 38M172 262l26 54") + E(150, 222, 44, 72, "#7a3fd0") + Q("M110 214h80v14h-80zM112 244h76v14h-76z", INK) + C(150, 122, 62, "#7a3fd0") + P("M126 66l-18 -38M174 66l18 -38M150 180v44") + face(150, 112, 0.9)],
  box: [/$^/, () =>
    P("M30 116l42 -52h156l42 52z", "#e8a65a") + R(30, 112, 240, 196, 8, "#d18a3c") + P("M150 64v48") + Q("M126 116h48v44l-24 -12l-24 12z", "#ffe9c2") + face(150, 210) + arms(30, 270, 206)],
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
  return said.split(/\s+(?:because|for|that|which|who|when|it|is|to|and)\b/i)[0].split(/\s+/).slice(0, 3).join(" ").slice(0, 22);
}

const svg = (inside, box = "-24 0 348 324") =>
  `<svg viewBox="${box}" aria-hidden="true" stroke="${INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">${inside}</svg>`;

export const thing = (kind) => svg((THINGS[kind] ?? THINGS.box)[1]());

export const judge = () => svg(
  P("M34 344q4 -128 118 -138h56q114 10 118 138z", "#3b1a5c") + P("M132 204l48 66l48 -66", "#fff") + Q("M168 236h24l8 92h-40z", "#e0303a") +
  [[96, 128], [264, 128], [90, 168], [270, 168], [104, 206], [256, 206], [116, 88], [244, 88]].map(([x, y]) => C(x, y, 30, "#fff")).join("") +
  E(180, 134, 76, 84, "#8a4b2a") + [[134, 58], [180, 42], [226, 58]].map(([x, y]) => C(x, y, 32, "#fff")).join("") + Q("M104 74q76 -40 152 0q-76 -14 -152 0z", "#fff") +
  face(180, 124) + `<g fill="none">${C(153, 126, 27, "none")}${C(207, 126, 27, "none")}</g>` +
  `<g class="gavel">${P("M286 262l22 -92")}${C(286, 266, 17, "#8a4b2a")}<g transform="rotate(14 308 160)">${R(266, 136, 88, 46, 10, "#d18a3c")}${P("M284 136v46M336 136v46")}</g></g>`,
  "0 0 380 344");

export const clerk = () => svg(
  P("M40 330q4 -112 88 -120h44q84 8 88 120z", "#5a7cf0") + P("M120 208l30 34l30 -34", "#fff") + E(150, 140, 62, 70, "#a35d35") +
  P("M80 122q-40 -66 22 -96q-6 -30 40 -22q52 -18 66 22q56 10 26 60q2 26 -14 38q-68 -40 -140 -2z", "#f0469a") + P("M102 26q34 34 118 74M142 4q18 40 88 68M86 96q60 -34 132 -6") +
  C(86, 168, 10, "#ffc933") + C(214, 168, 10, "#ffc933") + face(150, 142, 0.84) +
  `<g class="papers">${P("M188 232l74 14l-16 78l-74 -14z", "#fff")}${P("M202 252l44 8M198 270l44 8M194 288l28 6")}</g>`, "0 0 300 330");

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
