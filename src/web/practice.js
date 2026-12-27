import { detect, nameOf } from "./cast.js";
import { createStage } from "./stage.js";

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
  JUDGE: { name: "Judge", colour: "#5b2a8c", pitch: 0.7, rate: 0.98 },
  DEFENDANT: { name: "The defendant", colour: "#c91f30", pitch: 1.25, rate: 1.05 },
  WITNESS: { name: "The witness", colour: "#1d7a41", pitch: 0.95, rate: 1.12 },
  CLERK: { name: "Clerk", colour: "#2b4bd0", pitch: 1.5, rate: 1.15 },
};

let socket;
let role = "CLERK";
let line = null;
let pending = "";
let queue = [];
let current = null;
let heard = "";
let sound = null;
let ears = null;
let over = true;
let mute = false;
let calm = false;
let ruled = "";
let nextWitness = null;
let ticking;

const send = (message) => socket?.readyState === 1 && socket.send(JSON.stringify(message));
const plain = (text) => text.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ");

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

// Speaking

/** Different voices where the device has them. Otherwise pitch tells them apart. */
function voiceFor(who) {
  const all = window.speechSynthesis?.getVoices() ?? [];
  const english = all.filter((v) => v.lang.toLowerCase().startsWith("en"));
  return english[Object.keys(CAST).indexOf(who) % (english.length || 1)] ?? null;
}

function enqueue(text) {
  const words = plain(text).trim();
  if (!words) return;
  introduce(words);
  queue.push({ role, words, text });
  if (!current) next();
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
      listen();
    }
    return;
  }
  if (!current) {
    stopListening();
    send({ type: "info", name: "agentSpeaking", value: "on" });
  }
  current = item;
  if (item.sound) {
    const gallery = /(laugh|chuckle|gasp|cheer|groan)\.wav$/.exec(item.sound)?.[1];
    if (gallery && calm) return next();
    if (gallery) stage.gallery(gallery);
    else if (!calm) stage.gavel();
    let done = false;
    const over = () => {
      if (done) return;
      done = true;
      if (current === item) next();
    };
    // Without sound, the gallery still gets its moment.
    if (mute || calm) return setTimeout(over, 750);
    sound = new Audio(item.sound);
    // The next voice comes in over the last of the echo.
    sound.ontimeupdate = (event) => event.target.duration - event.target.currentTime < 0.45 && over();
    sound.onended = sound.onerror = over;
    sound.play().catch(over);
    return setTimeout(over, 3500);
  }
  setStatus(`${CAST[item.role].name} is speaking`);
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
    while (spans[item.shown ?? 0] && spans[item.shown ?? 0].at <= at) spans[item.shown ?? 0].className = "on", item.shown = (item.shown ?? 0) + 1;
  }, 85);
  if (mute || !window.speechSynthesis) return setTimeout(finished, readingTime);
  const speech = new SpeechSynthesisUtterance(item.words);
  item.speech = speech;
  speech.pitch = CAST[item.role].pitch;
  speech.rate = CAST[item.role].rate;
  const voice = voiceFor(item.role);
  if (voice) speech.voice = voice;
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

/** Brings the stamp down once the judge has said it. */
function decide({ role: who, words }) {
  if (who !== "JUDGE" || ruled || calm) return;
  const [stamp, happy] =
    /\bI (hereby )?overturn\b/i.test(words) ? ["Overturned!", true]
    : /\bmy ruling stands\b/i.test(words) ? ["Ruling stands!", false]
    : /\bfind for (the )?(plaintiff|you)\b/i.test(words) ? ["You win!", true]
    : /\bfind\b.*\bnot guilty\b/i.test(words) ? ["Not guilty!", false]
    : /\bfind\b.*\bguilty\b/i.test(words) ? ["You win!", true]
    : /\bI find for\b|\bcase dismissed\b/i.test(words) ? ["Not guilty!", false] : [];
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
  sound?.pause();
  quiet();
  if (!cut) return;
  const upTo = `${heard} ${(cut.words ?? "").slice(0, cut.reached ?? 0)}`.trim();
  send({ type: "interrupt", utteranceUntilInterrupt: upTo });
  send({ type: "info", name: "agentSpeaking", value: "off" });
}

// Listening

function listen() {
  if (over || ears || !Recognition) return setStatus("Your turn. Type your answer below.");
  ears = new Recognition();
  ears.lang = navigator.language.startsWith("en") ? navigator.language : "en-US";
  ears.interimResults = true;
  let said = "";
  ears.onresult = (event) => {
    said = [...event.results].map((r) => r[0].transcript).join(" ");
    setStatus(said);
  };
  ears.onerror = (event) => {
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      setStatus("The microphone is blocked. Type your answer below.");
      ears.blocked = true;
    }
  };
  ears.onend = () => {
    const blocked = ears?.blocked;
    ears = null;
    talk.classList.remove("listening");
    talk.textContent = "Talk";
    if (said.trim()) answer(said);
    else if (!blocked && !current && !over) setStatus("Your turn. Press Talk, or type below.");
  };
  try {
    ears.start();
    talk.textContent = "Listening...";
    talk.classList.add("listening");
    setStatus("Your turn. The court is listening.");
  } catch {
    ears = null;
    setStatus("Your turn. Type your answer below.");
  }
}

function stopListening() {
  const open = ears;
  ears = null;
  if (open) {
    open.onend = null;
    open.abort();
  }
  talk.textContent = calm ? "Speak" : "Object!";
  talk.classList.remove("listening");
}

function answer(text) {
  const words = text.trim();
  if (!words || over) return;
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
  setStatus("The court is thinking");
  send({ type: "prompt", voicePrompt: words, last: true });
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
  if (message.type === "speaker") {
    role = message.role;
    line = null;
  } else if (message.type === "text") {
    sound?.preemptible && sound.pause();
    line ??= add(role.toLowerCase(), CAST[role].name, "");
    line.textContent = plain(line.textContent + message.token);
    pending += message.token;
    // Speak whole sentences as they arrive, so the wait is short.
    const end = message.last ? pending.length : pending.search(/[.!?]["”']?\s[^.!?]*$/) + 1;
    if (end > 0) {
      enqueue(pending.slice(0, end));
      pending = pending.slice(end);
    }
    if (message.last) line = null;
  } else if (message.type === "play" && !message.preemptible) {
    // These wait their turn, so that they land after the words before them.
    queue.push({ sound: message.source });
    if (!current) next();
  } else if (message.type === "play" && !mute && !calm) {
    sound = new Audio(message.source);
    sound.preemptible = true;
    sound.play().catch(() => {});
  } else if (message.type === "calm") {
    calm = message.on;
    stage.calm(calm);
    if (current) talk.textContent = calm ? "Speak" : "Object!";
  } else if (message.type === "ruling") {
    $("card").href = `/ruling?id=${message.id}`;
    $("card").hidden = false;
  } else if (message.type === "end") {
    over = true;
    if (!current) finish();
  }
}

function finish() {
  over = true;
  stopListening();
  socket?.close(1000);
  setStatus("Court is adjourned.");
  quiet();
  $("controls").hidden = $("caption").hidden = true;
  $("final").hidden = false;
  $("outcome").textContent = calm ? "Take care of yourself." : $("card").hidden ? "That's all for today." : "It's official.";
}

$("start").onclick = () => {
  // Phones only allow speech that begins with a tap.
  if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(" "));
  over = false;
  document.body.classList.add("playing");
  $("lobby").classList.add("gone");
  $("lobby").inert = true;
  stage.open();
  const suing = asked.get("sue")?.trim().slice(0, 80);
  if (suing) {
    $("text").value = `I'm suing ${suing}`;
    stage.seat("DEFENDANT", detect(suing) ?? "box", `sue ${suing}`);
  }
  setStatus("Entering the court");
  socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/practice${location.search}`);
  socket.onmessage = (event) => receive(JSON.parse(event.data));
  socket.onclose = (event) => {
    if (over) return;
    finish();
    setStatus(event.code === 1013 ? event.reason : "The line dropped. Please try again.");
  };
};

talk.onclick = () => {
  if (ears) return ears.stop();
  if (current) object();
  listen();
};
$("form").onsubmit = (event) => {
  event.preventDefault();
  const box = $("text");
  if (!box.value.trim()) return;
  stopListening();
  answer(box.value);
  box.value = "";
};
$("mute").onchange = (event) => {
  mute = event.target.checked;
  if (mute) window.speechSynthesis?.cancel();
};
$("history").onclick = () => {
  $("record").hidden = false;
  $("record").scrollTop = $("record").scrollHeight;
  $("close").focus();
};
$("close").onclick = () => {
  $("record").hidden = true;
  $("history").focus();
};
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("record").hidden) return $("close").click();
  // The space bar is a second Object button, except where it already means something.
  if (event.code !== "Space" || over || event.repeat || event.target.closest("input,button,a,#record")) return;
  event.preventDefault();
  talk.click();
});
