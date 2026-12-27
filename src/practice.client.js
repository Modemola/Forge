// The practice courtroom. It speaks the same messages as Twilio's Conversation
// Relay, but uses the browser's own voices and speech recognition.
const $ = (id) => document.getElementById(id);
const log = $("log");
const status = $("status");
const talk = $("talk");
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const CAST = {
  JUDGE: { name: "Judge", pitch: 0.7, rate: 0.98 },
  DEFENDANT: { name: "The defendant", pitch: 1.25, rate: 1.05 },
  WITNESS: { name: "The witness", pitch: 0.95, rate: 1.12 },
  CLERK: { name: "Clerk", pitch: 1.5, rate: 1.15 },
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
  log.scrollTop = log.scrollHeight;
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
  queue.push({ role, words });
  if (!current) next();
}

function next() {
  const item = queue.shift();
  if (!item) {
    if (current) {
      current = null;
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
  setStatus(`${CAST[item.role].name} is speaking`);

  let done = false;
  const finished = () => {
    if (done || current !== item) return;
    done = true;
    heard += ` ${item.words}`;
    next();
  };
  // Some browsers never report that speech ended, so allow time to read it instead.
  const readingTime = 700 + item.words.length * 70;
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

function hush() {
  const cut = current;
  queue = [];
  pending = "";
  current = null;
  line = null;
  window.speechSynthesis?.cancel();
  sound?.pause();
  if (!cut) return;
  const upTo = `${heard} ${cut.words.slice(0, cut.reached ?? 0)}`.trim();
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
    talk.textContent = "Talk";
    if (said.trim()) answer(said);
    else if (!blocked && !current && !over) setStatus("Your turn. Press Talk, or type below.");
  };
  try {
    ears.start();
    talk.textContent = "Listening...";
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
  talk.textContent = "Object!";
}

function answer(text) {
  const words = text.trim();
  if (!words || over) return;
  if (current) hush();
  heard = "";
  add("you", "You", words);
  setStatus("The court is thinking");
  send({ type: "prompt", voicePrompt: words, last: true });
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
    log.scrollTop = log.scrollHeight;
    pending += message.token;
    // Speak whole sentences as they arrive, so the wait is short.
    const end = message.last ? pending.length : pending.search(/[.!?]["”']?\s[^.!?]*$/) + 1;
    if (end > 0) {
      enqueue(pending.slice(0, end));
      pending = pending.slice(end);
    }
    if (message.last) line = null;
  } else if (message.type === "play" && !mute) {
    sound = new Audio(message.source);
    sound.preemptible = message.preemptible;
    sound.play().catch(() => {});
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
  $("controls").hidden = true;
  $("start").hidden = false;
  $("start").textContent = "Sue something else";
}

$("start").onclick = () => {
  // Phones only allow speech that begins with a tap.
  if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(" "));
  log.replaceChildren();
  queue = [];
  pending = heard = "";
  current = line = null;
  over = false;
  $("start").hidden = $("card").hidden = true;
  $("controls").hidden = false;
  document.body.classList.add("playing");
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
  if (current) hush();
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
