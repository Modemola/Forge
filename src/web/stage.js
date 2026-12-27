// The courtroom engine. Everything that moves uses only transform and opacity,
// which phones can animate without redrawing the page. Nothing loops while the
// court is quiet, and slow devices are noticed and given less to do.
import { clerk, judge, nameOf, ready, thing } from "./cast.js";

const still = matchMedia("(prefers-reduced-motion: reduce)");
// Each shot has a middle, a size to fit, and a top that must never be cut off.
const SHOTS = {
  JUDGE: { x: 830, y: 390, w: 520, h: 620, top: 84 },
  DEFENDANT: { x: 1230, y: 560, w: 430, h: 540, top: 310 },
  CLERK: { x: 460, y: 565, w: 420, h: 530, top: 286 },
  WITNESS: { x: 130, y: 560, w: 430, h: 540, top: 310 },
  WIDE: { x: 790, y: 455, w: 1330, h: 770, top: -150 },
};
const MOODS = [
  ["angry", /outrag|scoff|huff|anger|angr|furious|snap|shout|boom|indignant|grumbl|roar/],
  ["shock", /gasp|panic|nervous|alarm|shock|startl/],
  ["smug", /smug|proud|grin|triumph|haught|laugh|cheer|chuckl|bright|cool|dream|delight/],
  ["sad", /sigh|quiet|soft|groan|winc|yawn|sad|whisper|weary|stiff/],
];
export const moodOf = (text) => {
  const cue = /\[([^\]]+)\]/.exec(text)?.[1].toLowerCase();
  return (cue && MOODS.find(([, words]) => words.test(cue))?.[0]) || "";
};

export function createStage(root) {
  root.innerHTML = `<div class="layer back"><div class="set"></div>
<div class="sign"><b>Order! Order!</b><span>No case too small</span></div></div>
<div class="layer mid"><i class="spot"></i>
<div class="actor" data-role="JUDGE">${judge()}</div><div class="wood bench"><b>The judge</b></div>
<div class="actor" data-role="CLERK">${clerk()}</div><div class="wood desk"><b>Clerk</b></div>
<div class="actor" data-role="WITNESS"></div><div class="wood stand"><b>Witness</b></div>
<div class="actor" data-role="DEFENDANT"></div><div class="wood dock"><b>Defendant</b></div></div>
<div class="layer front"><i class="crowd"></i></div><i class="shade"></i>
<canvas></canvas><div class="burst" hidden></div><div class="verdict" hidden></div>
<div class="curtain left"></div><div class="curtain right"></div>`;
  const $ = (selector) => root.querySelector(selector);
  new Image().src = new URL("./objection.webp", import.meta.url).href;
  const actors = Object.fromEntries([...root.querySelectorAll(".actor")].map((node) => [node.dataset.role, node]));
  const layers = [[$(".back"), 0.55], [$(".mid"), 1], [$(".front"), 1.25]];
  const canvas = $("canvas");
  const pen = canvas.getContext("2d");
  let shot = SHOTS.WIDE;
  let speaking = null;
  let calm = false;
  let lite = false;
  let size = { w: 1, h: 1 };
  let blinks;

  // Camera

  function aim(animate = true) {
    const { w } = size;
    // On a big screen the panel floats over the floor, and the camera allows for it.
    const h = size.h - (parseFloat(getComputedStyle(root).getPropertyValue("--reserve")) || 0);
    // A wide screen has room for the neighbours, so it stands further back.
    const wide = w / h > 1.35 && shot !== SHOTS.WIDE;
    const scale = Math.max(Math.min(w / shot.w, h / (wide ? 720 : shot.h)), 0.2);
    const middle = Math.min(wide ? 480 : shot.y, (wide ? SHOTS.JUDGE.top : shot.top) + h / 2 / scale);
    for (const [layer, depth] of layers) {
      // Nearer layers slide further, which is what makes a flat drawing look deep.
      const x = SHOTS.WIDE.x + (shot.x - SHOTS.WIDE.x) * (lite ? 1 : depth);
      layer.style.transitionDuration = animate && !still.matches ? "" : "0s";
      layer.style.transform = `translate3d(${w / 2 - x * scale}px,${h / 2 - middle * scale}px,0) scale(${scale})`;
    }
  }
  function look(name) {
    if (shot === SHOTS[name]) return;
    shot = SHOTS[name] ?? SHOTS.WIDE;
    aim();
    $(".spot").style.transform = `translate3d(${shot.x}px,0,0)`;
  }
  new ResizeObserver(([entry]) => {
    size = { w: entry.contentRect.width, h: entry.contentRect.height };
    const dots = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(size.w * dots);
    canvas.height = Math.round(size.h * dots);
    pen.setTransform(dots, 0, 0, dots, 0, 0);
    aim(false);
  }).observe(root);

  // Paint chips, dust and confetti

  let bits = [];
  let last = 0;
  let slow = 0;
  function frame(now) {
    const gap = Math.min(now - last, 50);
    // Four slow frames in one burst is a device asking for less.
    if (last && now - last > 40 && ++slow > 4) goLite();
    last = now;
    pen.clearRect(0, 0, size.w, size.h);
    bits = bits.filter((bit) => (bit.life -= gap) > 0 && bit.y < size.h + 20);
    for (const bit of bits) {
      bit.vy += bit.weight * gap;
      bit.x += bit.vx * gap;
      bit.y += bit.vy * gap;
      bit.turn += bit.spin * gap;
      pen.globalAlpha = Math.min(1, bit.life / 300);
      pen.fillStyle = bit.colour;
      pen.save();
      pen.translate(bit.x, bit.y);
      pen.rotate(bit.turn);
      pen.scale(1, bit.flat ? Math.cos(bit.turn * 2) : 1);
      pen.fillRect(-bit.size / 2, -bit.size / 2, bit.size, bit.flat ? bit.size * 0.6 : bit.size);
      pen.restore();
    }
    pen.globalAlpha = 1;
    if (bits.length) requestAnimationFrame(frame);
    else pen.clearRect(0, 0, size.w, size.h);
  }
  function throwBits(count, make) {
    if (still.matches || calm || document.hidden) return;
    const idle = !bits.length;
    for (let i = 0; i < (lite ? count / 3 : count); i++) bits.push({ turn: Math.random() * 6, spin: (Math.random() - 0.5) * 0.02, ...make() });
    if (idle) {
      last = slow = 0;
      requestAnimationFrame(frame);
    }
  }
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function goLite() {
    lite = true;
    root.classList.add("lite");
  }

  const animate = (node, frames, options) => (still.matches || calm ? null : node.animate(frames, options));

  function shake(force = 10) {
    animate($(".mid"), [0, 1, -0.8, 0.5, -0.3, 0].map((k) => ({ translate: `0 ${k * force}px` })), { duration: 320 });
  }

  // Faces

  function mouth(role, open) {
    const node = actors[role]?.querySelector(".open");
    if (!node) return;
    node.style.transform = `scaleY(${open})`;
    node.style.opacity = open ? 1 : 0;
    actors[role].querySelector(".shut").style.opacity = open ? 0 : 1;
  }
  function blink() {
    clearTimeout(blinks);
    blinks = setTimeout(() => {
      if (!document.hidden && !still.matches) {
        const node = pick(Object.values(actors));
        node.classList.add("blink");
        setTimeout(() => node.classList.remove("blink"), 130);
      }
      blink();
    }, 1400 + Math.random() * 2200);
  }
  blink();

  function mood(role, name) {
    actors[role].dataset.mood = calm ? "" : name;
  }

  /** Puts a thing in the dock or on the witness stand. */
  function seat(role, kind, text = "") {
    const node = actors[role];
    if (node.dataset.kind === kind) return;
    node.dataset.kind = kind;
    node.innerHTML = thing(kind);
    const label = kind === "box" && nameOf(text);
    if (label) {
      const tag = document.createElement("b");
      tag.className = "label";
      tag.textContent = label;
      node.append(tag);
    }
    node.classList.remove("here");
    ready(node).then(() => {
      if (node.dataset.kind !== kind) return;
      node.classList.add("here");
      climb(node);
    });
  }
  const climb = (node) =>
    animate(node, [{ translate: "0 320px", rotate: "-9deg" }, { translate: "0 -34px", rotate: "4deg", offset: 0.6 }, { translate: "0 0", rotate: "0deg" }], { duration: 620, easing: "cubic-bezier(.3,.7,.3,1)" });

  return {
    seat,
    look,
    seated: (role) => actors[role].dataset.kind,
    open(immediately = false) {
      root.classList.toggle("instant", immediately);
      root.classList.add("opened");
      aim(false);
    },
    /** Someone starts a sentence. */
    speak(role, text) {
      if (role !== speaking) {
        this.hush();
        speaking = role;
        actors[role].classList.add("speaking");
        animate(actors[role], [{ scale: "1 1" }, { scale: "1.05 .93" }, { scale: ".97 1.05" }, { scale: "1 1" }], { duration: 380, easing: "ease-out" });
      }
      if (role === "WITNESS" && !actors.WITNESS.dataset.kind) seat("WITNESS", "box", "");
      mood(role, moodOf(text));
      look(role);
      if (/outrag|gasp|panic/i.test(text) && role !== "DEFENDANT" && actors.DEFENDANT.dataset.kind) mood("DEFENDANT", "shock");
    },
    /** Called several times a second while words are being said. */
    talk(role, letter) {
      mouth(role, /[aeiou]/i.test(letter) ? 1 : /[a-z]/i.test(letter) ? 0.45 : 0.08);
    },
    hush() {
      if (!speaking) return;
      mouth(speaking, 0);
      actors[speaking].classList.remove("speaking");
      speaking = null;
    },
    gavel() {
      const arm = $(".gavel");
      animate(arm, [{ transform: "rotate(0)" }, { transform: "rotate(-38deg)", offset: 0.3 }, { transform: "rotate(52deg)", offset: 0.45 }, { transform: "rotate(40deg)", offset: 0.6 }, { transform: "rotate(0)" }], { duration: 720, easing: "ease-in" });
      setTimeout(() => {
        shake(14);
        const box = arm.getBoundingClientRect();
        const home = root.getBoundingClientRect();
        const x = box.right - home.left;
        const y = box.bottom - home.top;
        throwBits(26, () => ({ x, y, vx: (Math.random() - 0.5) * 0.6, vy: -Math.random() * 0.4, weight: 0.0011, size: 4 + Math.random() * 8, life: 500 + Math.random() * 400, colour: pick(["#ffe9c2", "#fff", "#d18a3c"]) }));
      }, still.matches ? 0 : 300);
    },
    /** The public reacts: laughing heads bob, and a gasp jolts the room. */
    gallery(what) {
      if (calm) return;
      const jolt = what === "gasp" || what === "groan";
      const up = { laugh: -16, chuckle: -8, gasp: -34, cheer: -46, groan: 22 }[what];
      animate($(".crowd"), [{ transform: "none" }, { transform: `translateY(${up}px)` }, { transform: "none" }], { duration: jolt ? 620 : 210, iterations: jolt ? 1 : what === "chuckle" ? 4 : 6, easing: "ease-in-out" });
      if (what === "gasp") shake(9);
      if (what === "gasp" || what === "laugh" || what === "chuckle") for (const role of ["CLERK", "WITNESS"]) if (role !== speaking) mood(role, what === "gasp" ? "shock" : "smug");
    },
    /** The caller talks over the court. */
    object() {
      if (calm) return;
      const burst = $(".burst");
      burst.hidden = false;
      burst.innerHTML = `<img src="${new URL("./objection.webp", import.meta.url).href}" alt="" draggable="false">`;
      for (const role of ["JUDGE", "DEFENDANT", "CLERK"]) mood(role, "shock");
      shake(18);
      const show = animate(burst, [{ transform: "scale(.2) rotate(-14deg)", opacity: 0 }, { transform: "scale(1.12) rotate(-5deg)", opacity: 1, offset: 0.18 }, { transform: "scale(1) rotate(-6deg)", opacity: 1, offset: 0.78 }, { transform: "scale(1.25) rotate(-6deg)", opacity: 0 }], { duration: 950, easing: "ease-out" });
      if (show) show.onfinish = () => (burst.hidden = true);
      else setTimeout(() => (burst.hidden = true), 900);
    },
    /** The stamp comes down. */
    verdict(words, happy) {
      const stamp = $(".verdict");
      stamp.textContent = words;
      stamp.hidden = false;
      stamp.classList.remove("settled");
      // Everyone wants to see the faces, so the stamp steps aside.
      setTimeout(() => stamp.classList.add("settled"), 2000);
      look("WIDE");
      mood("DEFENDANT", happy ? "shock" : "smug");
      mood("JUDGE", "smug");
      animate(stamp, [{ transform: "translate(-50%,-50%) scale(3.2) rotate(9deg)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(.94) rotate(-6deg)", opacity: 1, offset: 0.7 }, { transform: "translate(-50%,-50%) scale(1) rotate(-5deg)", opacity: 1 }], { duration: 420, easing: "cubic-bezier(.6,0,.9,.6)" });
      setTimeout(() => {
        shake(16);
        if (happy) throwBits(90, () => ({ x: Math.random() * size.w, y: -10 - Math.random() * size.h * 0.3, vx: (Math.random() - 0.5) * 0.12, vy: 0.08 + Math.random() * 0.12, weight: 0.0002, size: 7 + Math.random() * 8, life: 3200, flat: true, colour: pick(["#e0303a", "#5a7cf0", "#fff", "#2f9e55", "#f0469a"]) }));
      }, 300);
    },
    clear() {
      $(".verdict").hidden = $(".burst").hidden = true;
      this.hush();
      for (const role of ["DEFENDANT", "WITNESS"]) {
        actors[role].classList.remove("here");
        delete actors[role].dataset.kind;
        actors[role].replaceChildren();
      }
      for (const role of Object.keys(actors)) mood(role, "");
      look("WIDE");
    },
    /** A caller said something serious. The show stops. */
    calm(on) {
      calm = on;
      root.classList.toggle("calm", on);
      if (!on) return;
      bits = [];
      $(".verdict").hidden = $(".burst").hidden = true;
      for (const role of Object.keys(actors)) mood(role, "");
    },
  };
}
