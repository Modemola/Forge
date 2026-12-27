// The front page: pick a thing, and it answers back.
import { detect, LINES, nameOf, ready, thing } from "./cast.js";

const $ = (selector) => document.querySelector(selector);
const actor = $(".demo .actor");
const bubble = $(".bubble");
const name = $(".demo .wood b");
const input = $("#sue");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const kinds = Object.keys(LINES);
let at = 0;
let timer;
let mouth;

function flap(times) {
  clearInterval(mouth);
  const [open, shut] = [actor.querySelector(".open"), actor.querySelector(".shut")];
  const shape = (size) => {
    open.style.transform = `scaleY(${size})`;
    open.style.opacity = size ? 1 : 0;
    shut.style.opacity = size ? 0 : 1;
  };
  if (still) return;
  mouth = setInterval(() => (times-- > 0 ? shape([1, 0.5, 0.15][times % 3]) : (clearInterval(mouth), shape(0))), 95);
}

function show(kind, title, line, label) {
  actor.innerHTML = thing(kind);
  actor.dataset.mood = "smug";
  actor.dataset.kind = kind;
  if (label) {
    const tag = document.createElement("b");
    tag.className = "label";
    tag.textContent = label;
    actor.append(tag);
  }
  name.textContent = title;
  bubble.textContent = line;
  for (const button of document.querySelectorAll(".shelf button")) button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
  const body = actor.firstChild;
  actor.style.visibility = "hidden";
  ready(actor).then(() => body === actor.firstChild && arrive());
  if (!still) bubble.animate([{ transform: "scale(.86)", opacity: 0 }, { transform: "scale(1.02)", opacity: 1, offset: 0.7 }, { transform: "none" }], { duration: 300 });
  flap(Math.min(26, line.length / 2.4));
}
function arrive() {
  actor.style.visibility = "";
  if (!still) {
    actor.animate([{ transform: "translateY(70%) rotate(-7deg)" }, { transform: "translateY(-7%) rotate(3deg)", offset: 0.62 }, { transform: "none" }], { duration: 480, easing: "cubic-bezier(.3,.7,.3,1)" });
  }
}
const star = (kind) => show(kind, LINES[kind][0], LINES[kind][1]);

for (const kind of kinds) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.kind = kind;
  button.setAttribute("aria-label", LINES[kind][0]);
  button.style.setProperty("--n", kinds.indexOf(kind));
  button.onclick = () => {
    clearInterval(timer);
    star(kind);
    if (input) input.value = LINES[kind][2];
  };
  $(".shelf div").append(button);
}

// Nothing typed? Then it is the one in the dock.
input?.form.addEventListener("submit", () => {
  if (!input.value.trim()) input.value = LINES[kinds.find((kind) => actor.dataset.kind === kind) ?? kinds[0]][2];
});

// What you type climbs into the dock.
let typing;
input?.addEventListener("input", () => {
  clearInterval(timer);
  clearTimeout(typing);
  typing = setTimeout(() => {
    const said = input.value.trim();
    if (said.length < 3) return;
    const kind = detect(said) ?? "box";
    if (actor.dataset.said === kind && kind !== "box") return;
    actor.dataset.said = kind;
    show(kind, "Defendant", "You want to sue me? On what grounds?", kind === "box" ? nameOf(`sue ${said}`) : "");
  }, 380);
});

star(kinds[0]);
// The next few are fetched once the page has settled.
(window.requestIdleCallback ?? setTimeout)(() => kinds.slice(1, 3).forEach((kind) => (new Image().src = new URL(`./${kind}.webp`, import.meta.url).href)));
if (!still) {
  timer = setInterval(() => {
    const box = actor.getBoundingClientRect();
    if (!document.hidden && box.bottom > 0) star(kinds[(at = (at + 1) % kinds.length)]);
  }, 5200);
}
