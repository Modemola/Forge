import { asset } from "./assets.ts";
import type { StoredRuling } from "./ruling.ts";

export function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

type Options = { kind?: string; script?: string; head?: string; colour?: string };

function page(title: string, body: string, { kind = "", script = "", head = "", colour = "#ffc933" }: Options = {}): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<title>${escape(title)}</title><meta name="theme-color" content="${colour}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23c91f30'/%3E%3Cpath d='M8 9h13v8H8zM14 17v9' fill='%23ffc933' stroke='%23fff' stroke-width='3'/%3E%3C/svg%3E">
<link rel="preload" href="${asset("bowlby.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset("court.css")}">${script ? `<link rel="modulepreload" href="${asset("cast.js")}"><link rel="modulepreload" href="${asset("faces.js")}"><script type="module" src="${asset(script)}"></script>` : ""}${head}
</head><body class="${kind}">${body}</body></html>`;
}

/** What a chat app shows when somebody shares a link. */
function preview(site: string, title: string, description: string): string {
  return `<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">${
    site ? `<meta property="og:image" content="https://${escape(site)}${asset("share.jpg")}"><meta name="twitter:card" content="summary_large_image">` : ""}`;
}

const dial = (phone: string) => `tel:${escape(phone.replace(/[^+\d]/g, ""))}`;

export function practicePage(suing = "", appeal = false): string {
  const thing = suing.replace(/^(my|our) /i, "your ");
  const [title, what] = appeal
    ? ["The appeal", "Tell the judge why the ruling was wrong, out loud."]
    : suing ? [`You v. ${thing}`, "Tell the judge what it did, out loud. It will answer back."] : ["Court is in session", "Tell the judge what you are suing, out loud. It will answer back."];
  return page(
    "Sue Anything: the courtroom",
    `<div id="stage" class="stage" aria-hidden="true"></div>
<main id="lobby" class="lobby"><h1>${escape(title)}</h1>
<p>${what}</p><p id="tip" class="tip">Your browser will ask for the microphone. You can type instead.</p>
<button id="start" type="button" data-suing="${escape(suing)}">Enter the court</button></main>
<section id="panel" class="panel" aria-label="The trial" tabindex="-1"><div class="inner">
<div id="caption"><span id="who" hidden></span><p id="words"></p></div>
<p id="status" role="status"></p>
<div id="controls">
<button id="talk" type="button">Object!</button>
<form id="form"><input id="text" aria-label="Type your answer" placeholder="Or type it here" maxlength="600" autocomplete="off" enterkeyhint="send"><button class="blue">Send</button></form>
<div class="tools"><label><input id="mute" type="checkbox"> Mute the court</label><button id="history" type="button">Transcript</button></div>
</div>
<div id="final" class="final" hidden><h2 id="outcome" tabindex="-1"></h2><p id="after"></p><div><a id="card" class="button" href="/" hidden>See your ruling</a><a id="again" class="button plain" href="/">Sue something else</a></div></div>
</div></section>
<section id="record" role="dialog" aria-modal="true" aria-label="Everything said so far" hidden><button id="close" class="plain" type="button">Close</button><div id="log"></div></section>
<footer>Every voice is AI. Your browser turns your speech into text, and some browsers send the audio to their maker to do it. An outside AI service then reads that text, so please keep private details out of it. This is comedy, not legal advice.</footer>`,
    { kind: "court", script: "practice.js", colour: "#2a1233", head: `<link rel="modulepreload" href="${asset("stage.js")}"><link rel="modulepreload" href="${asset("voices.js")}"><link rel="modulepreload" href="${asset("line.js")}">` },
  );
}

export function homePage(phone: string, practice = false, site = ""): string {
  const pitch = "Take any thing to court. It talks back, you argue out loud, and the judge rules in about three minutes.";
  return page(
    "Sue Anything",
    `<header><div class="hero"><div class="pitch"><h1><img src="${asset("title.webp")}" width="1133" height="420" alt="Sue anything." fetchpriority="high"></h1>
<p>${pitch}</p>
${practice
    ? `<form class="sue" action="/practice" method="get"><label for="sue">What are you suing?</label><input id="sue" name="sue" maxlength="80" placeholder="my alarm clock" autocomplete="off" enterkeyhint="go"><button>Sue it</button></form>`
    : phone ? `<a class="button" href="${dial(phone)}">Call the court</a>` : ""}
</div><div class="demo" aria-hidden="true"><div class="bubble"></div><div class="actor"></div><div class="wood"><b></b></div></div></div></header>
<nav class="shelf" aria-label="Things people sue"><div></div></nav>
<section class="band phone">${phone
    ? `<p>The court takes phone calls</p><a href="${dial(phone)}">${escape(phone)}</a>`
    : "<p>The phone line opens soon.</p>"}</section>
<main class="band"><div class="two"><section><h2>Think the judge got it wrong?</h2>
<p>Every ruling can be appealed. ${phone ? "Call, say “appeal” and give the case number, or open" : "Open"} the ruling and press the button. You speak for whoever lost, even if that is a generator.</p></section>
<section><h2>Find your ruling</h2><form class="find" action="/ruling" method="get"><label for="id">Your six-digit case number</label>
<input id="id" name="id" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456" required><button class="blue">Open it</button></form></section></div></main>
<footer><p>Every voice in court is AI, and an outside AI service processes what you say, so please keep private details out of it. This is comedy, not legal advice.</p></footer>`,
    { kind: "home", script: "home.js", head: `<link rel="preload" href="${asset("generator.webp")}" as="image">` + preview(site, "Sue anything.", pitch) },
  );
}

/** Closed until its voices have been approved. Set QUOTE_VOICE=on to offer the button. */
const quoteVoice = () => process.env.QUOTE_VOICE === "on";

/** The button stays hidden unless the browser can speak. */
export function quoteBlock(quote: string, by: string, gavel = "/sounds/gavel.wav"): string {
  const words = quote.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  return `<div class="bubble"><blockquote>“${escape(words)}”<cite>${escape(by)}</cite></blockquote></div>${quoteVoice() ? `
<button hidden type="button" class="hear plain" data-label="Hear it in court" data-quote="${escape(words)}" data-by="${escape(by)}" data-gavel="${escape(gavel)}">Hear it in court</button>` : ""}`;
}

export function rulingPage(stored: StoredRuling, phone = "", practice = false, site = ""): string {
  const { ruling } = stored;
  if (stored.status === "pending" || !ruling) {
    return page(
      "Ruling being typed",
      message("The clerk is still typing", "Your ruling will appear here in a few seconds.", "the clerk"),
      { kind: "ruling message", script: "ruling.js", head: '<meta name="robots" content="noindex"><meta http-equiv="refresh" content="3">' },
    );
  }
  const won = ruling.winner === "plaintiff";
  const dashed = `${stored.id.slice(0, 3)}-${stored.id.slice(3)}`;
  const loser = won ? (ruling.thing || "the defendant").replace(/^an? /i, "the ") : "the plaintiff";
  const stamp = stored.appealOf
    ? stored.overturned ? "Overturned on appeal" : "Ruling stands"
    : won ? "Plaintiff wins" : "Not guilty";
  const appeal = stored.appealedBy
    ? `<h2>This ruling was appealed</h2><p><a href="/ruling?id=${escape(stored.appealedBy)}">See what happened next</a></p>`
    : `<h2>Was ${escape(loser)} robbed?</h2>
<p>Anyone can appeal, even you. Argue ${escape(loser)}’s side, and the judge can change the verdict.</p>
${phone ? `<p>Call <a href="${dial(phone)}">${escape(phone)}</a> and say “appeal ${escape(dashed)}”.</p>` : ""}
${practice ? `<p><a class="button" href="/practice?appeal=${escape(stored.id)}">Appeal in your browser</a></p>` : ""}`;
  // A witness or the judge can own the best line, but the loser should still look like one.
  const mood = won ? "sad" : "smug";
  return page(
    ruling.title,
    `<main><div class="top"><p>Case ${escape(dashed)}${stored.round ? `, appeal ${stored.round}` : ""}</p><h1>${escape(ruling.title)}</h1></div>
<div class="scene">${quoteBlock(ruling.quote, ruling.quoteBy)}
<div class="actor" aria-hidden="true" data-by="${escape(ruling.quoteBy)}" data-sued="${escape(ruling.thing || ruling.title.split(" v. ").at(-1)!)}" data-mood="${mood}"></div></div>
<div class="sheet"><div class="stamp">${stamp}</div>
<h2>Charge</h2><p>${escape(ruling.charge)}</p>
<h2>Reason</h2><p>${escape(ruling.reason)}</p>
<h2>Sentence</h2><p>${escape(ruling.sentence)}</p>
<div class="actions"><button id="share" class="blue" type="button" data-text="${escape(`${ruling.title}. ${ruling.sentence} Do you agree?`)}">Send this to someone</button></div></div>
<section class="appeal">${appeal}</section></main>
${quoteVoice() ? `<script type="module" src="${asset("quote.js")}"></script>` : ""}
<footer><a class="button plain" href="/">Sue something else</a><br>A comedy court with AI voices, not legal advice.</footer>`,
    { kind: "ruling", script: "ruling.js", head: `<meta name="robots" content="noindex">${preview(site, ruling.title, ruling.sentence)}` },
  );
}

/** A short notice with somebody to deliver it. */
function message(title: string, text: string, by: string): string {
  return `<main class="scene"><div class="actor" aria-hidden="true" data-by="${by}" data-sued=""></div><h1>${title}</h1><p>${text}</p></main>`;
}

export function missingPage(): string {
  return page("No such case", message("No such case", 'Check the six-digit case number. Rulings are thrown out after sixty days.</p><p><a class="button" href="/">Back to the court</a>', "the judge"), { kind: "ruling message", script: "ruling.js" });
}

/** The case may well exist, so this must not say otherwise. */
export function closedPage(): string {
  return page(
    "Records room closed",
    message("The records room is locked", "The clerk has gone to find the key. This page will try again in a few seconds.", "the clerk"),
    { kind: "ruling message", script: "ruling.js", head: '<meta http-equiv="refresh" content="8">' },
  );
}
