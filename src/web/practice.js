import { detect, nameOf } from "./cast.js";
import { createStage, moodOf } from "./stage.js";
import { openLine } from "./line.js";
import { speechFor } from "./voices.js";

// The practice courtroom. It speaks the same messages as Twilio's Conversation
// Relay, but uses the browser's own voices and speech recognition.
const $ = (id) => document.getElementById(id);
const log = $("log");
const status = $("status");
const talk = $("talk");
const stage = createStage($("stage"));
const asked = new URLSearchParams(location.search);
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const CAST = {
  JUDGE: { name: "Judge", colour: "#5b2a8c" },
  DEFENDANT: { name: "The defendant", colour: "#c91f30" },
  WITNESS: { name: "The witness", colour: "#1d7a41" },
  CLERK: { name: "Clerk", colour: "#2b4bd0" },
};

/** The line to the court. */
let court;
let role = "CLERK";
let line = null;
let pending = "";
let queue = [];
let current = null;
let heard = "";
let waiting = null;
let gallerySound = null;
let locked = false;
let replies = 0;
let ears = null;
let over = true;
let mute = false;
let calm = false;
let ruled = "";
let nextWitness = null;
let ticking;

/** Interruptions the court has not answered yet, and what arrived in the meantime. */
let unanswered = 0;
let held = [];

const send = (message) => court?.send(message);
/** Lets the court know that an answer is on its way, so that it does not take this for silence. */
let mentioned = 0;
function stillTalking(words) {
  if (over || !words.trim() || Date.now() - mentioned < 2000) return;
  mentioned = Date.now();
  send({ type: "prompt", voicePrompt: "...", last: false });
}
/** The court has more to say, even if it has gone quiet. */
let working = false;
/** The first words of the verdict have arrived. */
let deciding = false;
/** Once the verdict has been written, talking over it would lose it. */
const ruling = () => locked || deciding || queue.some((item) => item.final);
const plain = (text) => text.replace(/\[[^\]]*\]/g, " ").replace(/\bA I\b/g, "AI").replace(/\s+/g, " ");

function add(kind, name, text) {
  const p = document.createElement("p");
  p.className = kind;
  const who = document.createElement("strong");
  who.textContent = name;
  const words = document.createElement("span");
  words.textContent = text;
  p.append(who, words);
  log.append(p);
  return words;
}

// Sound

// Phones only let a page make noise after a tap, and only Web Audio stays allowed
// for the rest of the visit. Fetching early means a laugh is never late.
let audio = null;
const loaded = new Map();
function load(url) {
  if (!loaded.has(url)) {
    loaded.set(url, fetch(url).then((r) => r.arrayBuffer()).then((data) => new Promise((yes, no) => audio.decodeAudioData(data, yes, no))));
    loaded.get(url).catch(() => loaded.delete(url));
  }
  return loaded.get(url);
}
function unlock() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  audio = new Context();
  audio.resume?.().catch?.(() => {});
  // One at a time, in the order they are likely to be needed, so that a weak signal is left for the trial.
  void (async () => {
    for (const name of ["order", "murmur", "chuckle", "papers", "laugh", "door", "gasp", "gavel", "cheer", "groan"]) await load(`/sounds/${name}.wav`).catch(() => {});
  })();
}
/** Plays a sound. `then` runs as it fades, or at once if it cannot be heard. */
function play(url, then = () => {}) {
  let source = null;
  let stopped = false;
  let told = false;
  const done = () => {
    if (told) return;
    told = true;
    then();
  };
  if (!audio) return done(), { stop() {} };
  // On a bad network the show goes on without it.
  const late = setTimeout(() => ((stopped = true), done()), 900);
  load(url).then((buffer) => {
    clearTimeout(late);
    if (stopped) return;
    source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.start();
    setTimeout(done, Math.max(0, buffer.duration - 0.45) * 1000);
  }).catch(() => (clearTimeout(late), done()));
  return {
    stop() {
      stopped = true;
      clearTimeout(late);
      try {
        source?.stop();
      } catch {}
      done();
    },
  };
}

// The screen

/**
 * Some phone browsers give a height that includes their own toolbars, which
 * hides the buttons, so take the smallest height that anything admits to.
 */
function fit() {
  let tall = innerHeight;
  // A keyboard also makes this smaller, but the browser moves the page for that.
  const view = window.visualViewport;
  if (view && document.activeElement !== $("text")) tall = Math.min(tall, view.height * view.scale);
  // In case Chrome on an iPhone admits to nothing: measured, its bars and the clock take this much.
  if (/iPhone.*CriOS/.test(navigator.userAgent) && screen.height >= 812 && innerHeight > innerWidth) tall = Math.min(tall, screen.height - 182);
  const court = document.querySelector(".court");
  court.style.setProperty("--tall", `${Math.round(tall)}px`);
  court.classList.toggle("snug", tall <= 720 && innerWidth < 540);
}
fit();
addEventListener("resize", fit);
window.visualViewport?.addEventListener("resize", fit);

// Speaking

function enqueue(text, final) {
  const words = plain(text).trim();
  if (!words) return;
  introduce(words);
  queue.push({ role, words, text, final });
  if (!current) next();
  else if (final) button();
}

/** Works out who should be standing where from what is being said. */
function introduce(words) {
  if (asked.has("appeal") && !stage.seated("DEFENDANT")) {
    const title = /\bv\. (.+)/.exec(words)?.[1];
    const kind = detect(title ?? "");
    if (title) stage.seat("DEFENDANT", kind ?? "box", `sue ${title}`);
  }
  if (role === "WITNESS" || !/\b(call|calling|bring|stand|sworn|summon)\b/i.test(words)) return;
  const kind = detect(words);
  if (kind && kind !== stage.seated("DEFENDANT")) nextWitness = [kind, words];
  else if (!kind && nameOf(words)) nextWitness = ["box", words];
}

function next() {
  const item = queue.shift();
  if (!item) {
    if (current) {
      current = null;
      quiet();
      send({ type: "info", name: "agentSpeaking", value: "off" });
      if (over) return finish();
      // After the last word, all that is left is for the court to close.
      if (locked) return (talk.textContent = "Court is adjourned");
      if (deciding) return button();
      if (working) {
        // That was only something to fill the wait, so it is not the caller's turn yet.
        setStatus("");
        button("thinking");
        return expectReply();
      }
      listen();
    }
    return;
  }
  expected();
  if (!current) {
    // The court spoke while they were part-way through an answer. What they said still counts.
    if (ears?.said && !item.final && !ruling()) return cutIn(ears.said);
    stopListening();
    send({ type: "info", name: "agentSpeaking", value: "on" });
  }
  current = item;
  // Nobody may talk over the verdict, or its end would be lost.
  // A groan or a cheer in the middle of it changes nothing.
  if (!item.sound) locked = Boolean(item.final);
  button();
  if (item.sound) {
    const gallery = /(laugh|chuckle|gasp|cheer|groan)\.wav$/.exec(item.sound)?.[1];
    if (gallery && calm) return next();
    if (gallery) stage.gallery(gallery);
    else if (!calm) stage.gavel();
    // Without sound, the gallery still gets its moment.
    const after = () => current === item && next();
    if (mute || calm) return setTimeout(after, 750);
    gallerySound = play(item.sound, after);
    return;
  }
  setStatus(!calm && !locked && replies === 1 ? "Tap Object! to cut in." : "");
  if (item.role === "WITNESS" && nextWitness) {
    stage.seat("WITNESS", ...nextWitness);
    nextWitness = null;
  }
  if (item.role === "DEFENDANT" && !stage.seated("DEFENDANT")) stage.seat("DEFENDANT", "box");
  stage.speak(item.role, item.text);
  const spans = caption(item);

  let done = false;
  const finished = () => {
    if (done || current !== item) return;
    done = true;
    heard += ` ${item.words}`;
    for (const span of spans) span.className = "on";
    decide(item);
    next();
  };
  // Some browsers never report that speech ended, so allow time to read it instead.
  const readingTime = 700 + item.words.length * 70;
  const began = performance.now();
  clearInterval(ticking);
  // Mouths and words move together. Real word timings win where the browser sends them.
  ticking = setInterval(() => {
    if (current !== item || document.hidden) return;
    const guess = ((performance.now() - began) / readingTime) * item.words.length * 1.1;
    const at = Math.min(Math.max(item.reached ?? 0, item.reached === undefined ? guess : 0), item.words.length);
    stage.talk(item.role, item.words[Math.floor(item.reached === undefined ? at : at + Math.random() * 5)] ?? "a");
    const shown = item.shown ?? 0;
    let lit = shown;
    while (spans[lit] && spans[lit].at <= at) spans[lit++].className = "on";
    item.shown = lit;
    item.lit = spans[lit]?.at ?? item.words.length;
    if (lit > shown) follow(spans[lit - 1]);
  }, 85);
  if (mute || !window.speechSynthesis) return setTimeout(finished, readingTime);
  const speech = speechFor(item.role, item.words, moodOf(item.text));
  item.speech = speech;
  speech.onend = finished;
  speech.onerror = () => setTimeout(finished, readingTime);
  speech.onboundary = (event) => (item.reached = event.charIndex);
  speechSynthesis.speak(speech);
  setTimeout(finished, readingTime * 2 + 2500);
}

function quiet() {
  clearInterval(ticking);
  stage.hush();
}

/** Shows the line being spoken, one word at a time. */
function caption(item) {
  $("who").textContent = CAST[item.role].name;
  $("who").style.setProperty("--c", CAST[item.role].colour);
  $("who").hidden = false;
  const box = $("words");
  box.replaceChildren();
  $("caption").scrollTop = 0;
  let at = 0;
  return item.words.split(" ").map((word) => {
    const span = document.createElement("span");
    span.textContent = word;
    span.at = at;
    at += word.length + 1;
    box.append(span, " ");
    return span;
  });
}

/** Long speeches scroll, so that the word being said can always be seen. */
function follow(word) {
  const box = $("caption");
  const below = word.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
  if (below > 0) box.scrollTop += below + 4;
}

/** The caller's own words, as large as everybody else's. */
function showYou(words) {
  $("who").textContent = "You";
  $("who").style.setProperty("--c", "#1d7a41");
  $("who").hidden = false;
  const span = document.createElement("span");
  span.className = "on";
  span.textContent = words[0].toUpperCase() + words.slice(1);
  $("words").replaceChildren(span);
  $("caption").scrollTop = $("caption").scrollHeight;
}

/** The big button says what it will do now. */
function button(state = "") {
  talk.classList.toggle("listening", state === "listening");
  talk.disabled = state === "thinking" || ruling();
  talk.textContent =
    state === "listening" ? "Listening..."
    : state === "thinking" ? (calm ? "One moment" : "Thinking")
    : ruling() ? "The judge is ruling"
    : current ? (calm ? "Speak" : "Object!") : "Talk";
  talk.classList.toggle("thinking", state === "thinking");
}

/** Brings the stamp down once the judge has said it. */
function decide({ role: who, words, final }) {
  // A judge can say "before I find for the plaintiff" at any time, but only rules once.
  if (who !== "JUDGE" || !final || ruled || calm) return;
  // In the same order as spokenWinner on the server, so that the card and the stamp agree.
  const found = /\bI find for (?:((?:the )?plaintiff|you)\b)?/i.exec(words);
  const guilt = /\bI find\b[^.!?]*?\b(not )?guilty\b/i.exec(words);
  const [stamp, happy] =
    /\bI (hereby )?overturn\b(?! nothing)/i.test(words) ? ["Overturned!", true]
    : /\bruling stands\b/i.test(words) ? ["Ruling stands!", false]
    : found ? (found[1] ? ["You win!", true] : ["Not guilty!", false])
    : guilt ? (guilt[1] ? ["Not guilty!", false] : ["You win!", true])
    : /\bcase dismissed\b/i.test(words) ? ["Dismissed!", false] : [];
  if (!stamp) return;
  ruled = stamp;
  stage.verdict(stamp, happy);
}

function hush() {
  const cut = current;
  queue = [];
  pending = "";
  current = null;
  line = null;
  window.speechSynthesis?.cancel();
  waiting?.stop();
  gallerySound?.stop();
  quiet();
  if (!cut) return;
  const upTo = `${heard} ${(cut.words ?? "").slice(0, cut.reached ?? cut.lit ?? 0)}`.trim();
  heard = "";
  if (court && !over) unanswered += 1;
  send({ type: "interrupt", utteranceUntilInterrupt: upTo });
  send({ type: "info", name: "agentSpeaking", value: "off" });
}

/** Gives way to words the caller has already said. */
function cutIn(words) {
  stopListening();
  queue = [];
  pending = "";
  line = null;
  unanswered += 1;
  send({ type: "interrupt", utteranceUntilInterrupt: "" });
  answer(words);
}

// Listening

// Apple does not hear other kinds of English, and says so by failing.
const APPLE = /^en-(US|GB|AU|CA|IN|IE|NZ|SG|ZA|PH)$/i;
let safeLanguage = false;
const TROUBLE = {
  "audio-capture": "No microphone was found. Type your answer below.",
  network: "The signal is too weak to hear you. Try again, or type below.",
  "language-not-supported": "Sorry, tap Talk and say that again.",
};

/** Google knows Nigerian English, but only listens for it if asked. Apple does not have it. */
function accent() {
  if (safeLanguage) return "en-US";
  const lagos = Intl.DateTimeFormat().resolvedOptions().timeZone === "Africa/Lagos";
  if (lagos && /Android/.test(navigator.userAgent)) return "en-NG";
  if (!navigator.language.startsWith("en")) return "en-US";
  return /iPhone|iPad|Macintosh/.test(navigator.userAgent) && !APPLE.test(navigator.language) ? "en-GB" : navigator.language;
}

function listen() {
  if (over || ears || !Recognition) return button(), setStatus("Your turn. Type your answer below.");
  const mine = (ears = new Recognition());
  ears.lang = accent();
  ears.interimResults = true;
  let said = "";
  // Some browsers go on reporting after they were told to stop, when somebody else may be listening.
  ears.onresult = (event) => {
    if (ears !== mine) return;
    said = [...event.results].map((r) => r[0].transcript).join(" ");
    mine.said = said.trim();
    if (said.trim()) showYou(said.trim());
    stillTalking(said);
  };
  let trouble = "";
  ears.onerror = (event) => {
    if (ears !== mine) return;
    trouble = TROUBLE[event.error] ?? "";
    if (event.error === "language-not-supported") safeLanguage = true;
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      setStatus("The microphone is blocked. Type your answer below.");
      if (!current) button();
      mine.blocked = true;
    }
  };
  ears.onend = () => {
    if (ears !== mine) return;
    const { blocked } = mine;
    ears = null;
    button();
    const words = said;
    said = "";
    if (words.trim()) answer(words);
    else if (!blocked && !current && !over) setStatus(trouble || "I didn't hear you. Tap Talk, or type below.");
  };
  try {
    // Words said before the microphone is open are lost, so only ask once it is.
    const ready = () => {
      clearTimeout(opening);
      if (ears === mine && !said) setStatus("Your turn. Say it out loud.");
    };
    const opening = setTimeout(ready, 1200);
    ears.onaudiostart = ready;
    setStatus("One second...");
    ears.start();
    button("listening");
  } catch {
    ears = null;
    button();
    setStatus("Your turn. Tap Talk, or type below.");
  }
}

/** The caller has finished. Some browsers never confirm it, so after a moment we take their word. */
function doneTalking() {
  const mine = ears;
  mine.stop();
  setTimeout(() => {
    if (ears !== mine) return;
    mine.onend();
    mine.abort();
  }, 1500);
}

function stopListening() {
  const open = ears;
  ears = null;
  if (open) {
    open.onend = null;
    open.abort();
  }
  button();
}

function answer(text) {
  const words = text.trim();
  if (!words || over || ruling()) return;
  if (current) object();
  heard = "";
  add("you", "You", words);
  if (!stage.seated("DEFENDANT")) {
    const kind = detect(words);
    if (kind || nameOf(words)) {
      stage.seat("DEFENDANT", kind ?? "box", words);
      stage.look("DEFENDANT");
    }
  } else stage.look("WIDE");
  showYou(words);
  setStatus("");
  button("thinking");
  replies += 1;
  send({ type: "prompt", voicePrompt: words, last: true });
  expectReply();
}

/** The court always answers well inside this time. If it has not, give the caller their turn back. */
let stuck = null;
function expected() {
  clearTimeout(stuck);
  stuck = null;
}
function expectReply() {
  expected();
  stuck = setTimeout(() => {
    stuck = null;
    if (over || current) return;
    if (!court.settled() || deciding) return expectReply();
    unanswered = 0;
    working = false;
    for (const one of held.splice(0)) receive(one);
    if (current || ears) return;
    listen();
    setStatus("The court lost its place. Please say that again.");
  }, 15_000);
}

function object() {
  hush();
  stage.object();
}

// The call

function setStatus(text) {
  status.textContent = text;
}

function receive(message) {
  if (message.type === "interrupted") {
    unanswered = Math.max(0, unanswered - 1);
    if (unanswered) return;
    working = false;
    const late = held;
    held = [];
    // Speech that was already on its way counts for nothing, unless it was the verdict.
    for (const one of late) if (!message.honoured || !["text", "play"].includes(one.type)) receive(one);
  } else if (unanswered > 0) {
    held.push(message);
  } else if (message.type === "speaker") {
    role = message.role;
    line = null;
    pending = "";
  } else if (message.type === "text") {
    working = false;
    // Only the verdict and what follows it cannot be interrupted.
    if (deciding !== (message.interruptible === false)) {
      deciding = !deciding;
      if (current) button();
    }
    waiting?.stop();
    line ??= add(role.toLowerCase(), CAST[role].name, "");
    line.textContent = plain(line.textContent + message.token);
    pending += message.token;
    // Speak whole sentences as they arrive, so the wait is short.
    const end = message.last ? pending.length : pending.search(/[.!?]["”']?\s[^.!?]*$/) + 1;
    if (end > 0) {
      enqueue(pending.slice(0, end), message.interruptible === false);
      pending = pending.slice(end);
    }
    if (message.last) line = null;
  } else if (message.type === "play" && !message.preemptible) {
    // These wait their turn, so that they land after the words before them.
    queue.push({ sound: message.source });
    if (!current) next();
  } else if (message.type === "play") {
    working = true;
    if (mute || calm) return;
    waiting?.stop();
    waiting = play(message.source);
  } else if (message.type === "calm") {
    calm = message.on;
    stage.calm(calm);
    if (current) button();
  } else if (message.type === "ruling") {
    $("card").href = `/ruling?id=${message.id}`;
    $("card").hidden = false;
  } else if (message.type === "end") {
    over = true;
    if (!current) finish();
  }
}

const ENDINGS = {
  "You win!": "You won!",
  "Not guilty!": "You lost.",
  "Dismissed!": "Case dismissed.",
  "Overturned!": "You won the appeal!",
  "Ruling stands!": "You lost the appeal.",
};

function finish(title = "", after = "") {
  over = true;
  stopListening();
  expected();
  court?.close();
  awake?.release?.().catch(() => {});
  quiet();
  stage.look("WIDE");
  $("controls").hidden = $("caption").hidden = $("status").hidden = true;
  $("final").hidden = false;
  const official = !$("card").hidden;
  $("outcome").textContent = title || (calm ? "Take care of yourself." : (ENDINGS[ruled] ?? (official ? "The judge has ruled." : "No ruling today.")));
  $("after").textContent = after || (official ? "The clerk has typed it all up." : !calm && ruled === "Dismissed!" ? "The court never heard you. Speak up, or type your answer." : "");
  if (calm) $("again").textContent = "Back to the start";
  // Whoever cannot see the page hears how it ended.
  $("outcome").focus({ preventScroll: true });
  if (title || (!official && ruled === "Dismissed!" && !calm)) {
    $("again").textContent = "Try again";
    $("again").href = location.href;
  }
}

// A phone that goes to sleep would end the trial.
let awake = null;
async function stayAwake() {
  if (over || document.hidden) return;
  awake = await navigator.wakeLock?.request("screen").catch(() => null);
  // The trial may have ended while the phone was thinking about it.
  if (over) awake?.release?.().catch(() => {});
}
document.addEventListener("visibilitychange", () => {
  stayAwake();
  wake();
  // The network may have gone while nobody was looking. Asking is how the line finds out.
  if (!document.hidden && !over) send({ type: "info", name: "here" });
});

/** A phone call or a locked screen can put the sound to sleep. */
function wake() {
  if (audio && audio.state !== "running" && !document.hidden) audio.resume?.()?.catch?.(() => {});
}

if (!Recognition) $("tip").textContent = "This browser cannot listen, so you will type your side. The court still talks.";

$("start").onclick = () => {
  // Phones only allow speech that begins with a tap.
  if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(" "));
  unlock();
  over = false;
  stayAwake();
  document.body.classList.add("playing");
  $("lobby").classList.add("gone");
  $("lobby").inert = true;
  $("panel").focus({ preventScroll: true });
  stage.open();
  const { suing } = $("start").dataset;
  if (suing) {
    stage.seat("DEFENDANT", detect(suing) ?? "box", `sue ${suing}`);
  }
  button("thinking");
  talk.textContent = "All rise";
  court = openLine(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/practice${location.search}`, { receive, waiting: badSignal, lost });
};

const BAD_SIGNAL = "Weak signal. Reconnecting...";
let before = "";
function badSignal(on) {
  if (on) {
    if (status.textContent !== BAD_SIGNAL) before = status.textContent;
    return setStatus(BAD_SIGNAL);
  }
  if (status.textContent === BAD_SIGNAL) setStatus(before);
  // Their answer has only just got through, so the wait starts again.
  if (stuck) expectReply();
}

function lost(code) {
  if (over) return;
  // The whole verdict is already here, so nothing is lost. Let it be heard to the end.
  if (!$("card").hidden) {
    over = true;
    if (!current) finish();
    return;
  }
  hush();
  if (code === 1013) finish("The court is full.", "Please try again a little later.");
  else finish("The line dropped.", "That was us or the network, not your case.");
}

talk.onclick = () => {
  wake();
  if (ears) return doneTalking();
  if (ruling()) return;
  if (current) object();
  if (!Recognition) $("text").focus();
  listen();
};
$("text").oninput = () => stillTalking($("text").value);
$("form").onsubmit = (event) => {
  event.preventDefault();
  wake();
  const box = $("text");
  if (!box.value.trim() || ruling()) return;
  stopListening();
  answer(box.value);
  box.value = "";
};
$("mute").onchange = (event) => {
  mute = event.target.checked;
  if (!mute) return;
  window.speechSynthesis?.cancel();
  waiting?.stop();
  gallerySound?.stop();
};
$("history").onclick = () => {
  $("record").hidden = false;
  $("panel").inert = true;
  $("record").scrollTop = $("record").scrollHeight;
  $("close").focus();
};
$("close").onclick = () => {
  $("record").hidden = true;
  $("panel").inert = false;
  (over ? $("outcome") : $("history")).focus();
};
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("record").hidden) return $("close").click();
  // The space bar is a second Object button, except where it already means something.
  if (event.code !== "Space" || over || !$("record").hidden || event.repeat || event.target.closest("input,button,a,#record")) return;
  event.preventDefault();
  if (!talk.disabled) talk.click();
});
