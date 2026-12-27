// Puts the right face on a ruling card.
import { clerk, detect, judge, nameOf, thing } from "./cast.js";

const actor = document.querySelector(".scene .actor");
if (actor) {
  const { by, sued, mood } = actor.dataset;
  const person = /\bjudge\b/i.test(by) ? judge() : /\bclerk\b/i.test(by) ? clerk() : null;
  const kind = detect(by) ?? detect(sued) ?? "box";
  actor.innerHTML = person ?? thing(kind);
  actor.dataset.mood = person ? "smug" : mood;
  if (!person && kind === "box") {
    const label = document.createElement("b");
    label.className = "label";
    label.textContent = nameOf(`sue ${sued}`);
    actor.append(label);
  }
  const [open, shut] = [actor.querySelector(".open"), actor.querySelector(".shut")];
  let timer;
  document.addEventListener("speaking", ({ detail: on }) => {
    clearInterval(timer);
    const shape = (size) => {
      open.style.transform = `scaleY(${size})`;
      open.style.opacity = size ? 1 : 0;
      shut.style.opacity = size ? 0 : 1;
    };
    shape(0);
    if (on) timer = setInterval(() => shape([1, 0.5, 0.15, 0.7][Math.floor(Math.random() * 4)]), 90);
  });
}

const share = document.getElementById("share");
if (share) {
  share.onclick = async () => {
    const link = { title: document.title, text: "The court has ruled. Do you agree?", url: location.href };
    try {
      if (navigator.share) await navigator.share(link);
      else {
        await navigator.clipboard.writeText(link.url);
        share.textContent = "Link copied";
      }
    } catch {}
  };
}
