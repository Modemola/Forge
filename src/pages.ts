import type { StoredRuling } from "./ruling.ts";

export function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function page(title: string, body: string, head = ""): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>${head}
<style>
:root{--ink:#1d2433;--paper:#fbfaf6;--bench:#24402f;--stamp:#b3261e}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 16px;background:var(--bench);color:var(--ink);font:18px/1.5 Georgia,"Times New Roman",serif}
main{width:100%;max-width:560px;background:var(--paper);padding:36px 28px;border-radius:4px;box-shadow:0 12px 40px #0006}
h1{font-size:32px;line-height:1.15;margin:0 0 16px}
h2{font-size:17px;margin:24px 0 2px}
p{margin:0 0 12px}
.stamp{display:inline-block;margin:20px 0 4px;padding:6px 14px;border:3px solid var(--stamp);color:var(--stamp);font-size:22px;font-weight:bold;transform:rotate(-3deg)}
blockquote{margin:24px 0 0;padding-top:20px;border-top:1px solid #1d243333;font-size:22px;font-style:italic}
cite{display:block;font-size:16px;font-style:normal;margin-top:6px}
.hear{margin-top:14px;font-size:20px;padding:12px 20px}
.appeal{margin-top:28px;padding-top:4px;border-top:1px solid #1d243333}
.button{display:inline-block;background:var(--bench);color:#fff;padding:10px 16px;border-radius:4px;text-decoration:none}
footer{margin-top:28px;font-size:15px;color:#4b5262}
a{color:var(--bench)}
.phone{font-size:30px;font-weight:bold;white-space:nowrap}
label{display:block;margin-top:24px}
input,button{font:inherit;padding:10px 12px;border-radius:4px;border:1px solid #1d243366}
input{width:9em}button{background:var(--bench);color:#fff;border-color:var(--bench);cursor:pointer}
</style></head><body><main>${body}</main></body></html>`;
}

export function practicePage(): string {
  return page(
    "Practice courtroom",
    `<h1 class="intro">The practice courtroom</h1>
<p class="intro">Sue a thing, out loud, in your browser. Headphones help. In the phone version, the voices can act.</p>
<style>
.playing main{padding:20px 20px 16px;height:calc(100dvh - 32px);display:flex;flex-direction:column}.playing{padding:16px 12px}
.playing .intro,.playing footer{display:none}.playing #log{flex:1;overflow-y:auto;min-height:0}
#log p{margin:0 0 14px}#log strong{display:block;font-size:15px}#log .you{padding-left:28px}
#status{min-height:1.5em;margin:12px 0 8px;color:#4b5262}
[hidden]{display:none!important}
#talk{width:100%;font-size:22px;padding:16px;margin-bottom:12px}
#form{display:flex;gap:8px}#form input{flex:1;min-width:0;width:auto}
.mute{margin-top:14px;font-size:15px}.mute input{width:auto}
</style>
<div id="log"></div>
<p id="status" role="status"></p>
<button id="start" type="button">Enter the court</button>
<p><a id="card" href="/" hidden>See your ruling</a></p>
<div id="controls" hidden>
<button id="talk" type="button">Object!</button>
<form id="form"><input id="text" aria-label="Type your answer" placeholder="Or type your answer" maxlength="600" autocomplete="off"><button>Send</button></form>
<label class="mute"><input id="mute" type="checkbox"> Mute the court</label>
</div>
<footer>Every voice is AI. Your browser turns your speech into text, and some browsers send the audio to their maker to do it. An outside AI service then reads that text, so please keep private details out of it. This is comedy, not legal advice.</footer>
<script src="/practice.js" type="module"></script>`,
  );
}

export function homePage(phone: string, practice = false): string {
  const number = phone
    ? `<p><a class="phone" href="tel:${escape(phone.replace(/[^+\d]/g, ""))}">${escape(phone)}</a></p>`
    : "<p>The phone line opens soon.</p>";
  return page(
    "Sue Anything",
    `<h1>Sue anything. It has to defend itself.</h1>
<p>Call the court and sue your alarm clock, your knee or Mondays. The thing you sue takes the stand, and the judge gives a verdict in about three minutes.</p>
${number}
<p>To appeal somebody else's case, call and say “appeal” with the case number.</p>
${practice ? '<p><a href="/practice">Try it in your browser</a></p>' : ""}
<form action="/ruling" method="get"><label for="id">Find your ruling by case number</label>
<input id="id" name="id" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456" required> <button>Open ruling</button></form>
<footer>Every voice in court is AI, and an outside AI service processes what you say, so please keep private details out of it. This is comedy, not legal advice.</footer>`,
  );
}

/** The button stays hidden unless the browser can speak. */
export function quoteBlock(quote: string, by: string, gavel = "/sounds/gavel.wav"): string {
  const words = quote.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  return `<blockquote>“${escape(words)}”<cite>${escape(by)}</cite></blockquote>
<button hidden type="button" class="hear" data-label="Hear it in court" data-quote="${escape(words)}" data-by="${escape(by)}" data-gavel="${escape(gavel)}">Hear it in court</button>`;
}

export function rulingPage(stored: StoredRuling, phone = "", practice = false): string {
  const { ruling } = stored;
  if (stored.status === "pending" || !ruling) {
    return page(
      "Ruling being typed",
      "<h1>The clerk is still typing</h1><p>Your ruling will appear here in a few seconds.</p>",
      '<meta name="robots" content="noindex"><meta http-equiv="refresh" content="3">',
    );
  }
  const won = ruling.winner === "plaintiff";
  const dashed = `${stored.id.slice(0, 3)}-${stored.id.slice(3)}`;
  const loser = won ? ruling.thing || "the defendant" : "the plaintiff";
  const stamp = stored.appealOf
    ? stored.overturned ? "Overturned on appeal" : "Upheld on appeal"
    : won ? "Plaintiff wins" : "Not guilty";
  const appeal = stored.appealedBy
    ? `<h2>This ruling was appealed</h2><p><a href="/ruling?id=${escape(stored.appealedBy)}">See what happened next</a></p>`
    : `<h2>Was ${escape(loser)} robbed?</h2>
<p>Take the case yourself. You speak for ${escape(loser)}, and the judge can change the verdict.</p>
${phone ? `<p>Call <a href="tel:${escape(phone.replace(/[^+\d]/g, ""))}">${escape(phone)}</a> and say “appeal ${escape(dashed)}”.</p>` : ""}
${practice ? `<p><a class="button" href="/practice?appeal=${escape(stored.id)}">Appeal in your browser</a></p>` : ""}`;
  return page(
    ruling.title,
    `<p>Case ${escape(dashed)}${stored.round ? `, appeal ${stored.round}` : ""}</p>
<h1>${escape(ruling.title)}</h1>
${quoteBlock(ruling.quote, ruling.quoteBy)}
<h2>Charge</h2><p>${escape(ruling.charge)}</p>
<div class="stamp">${stamp}</div>
<h2>Reason</h2><p>${escape(ruling.reason)}</p>
<h2>Sentence</h2><p>${escape(ruling.sentence)}</p>
<section class="appeal">${appeal}
<button id="share" type="button">Send this to someone</button></section>
<script>
document.getElementById("share").onclick = async (event) => {
  const link = { title: document.title, text: "The court has ruled. Do you agree?", url: location.href };
  try {
    if (navigator.share) await navigator.share(link);
    else { await navigator.clipboard.writeText(link.url); event.target.textContent = "Link copied"; }
  } catch {}
};
</script>
<script src="/quote.js"></script>
<footer><a href="/">Sue something yourself</a>. A comedy court with AI voices, not legal advice.</footer>`,
    `<meta name="robots" content="noindex"><meta property="og:title" content="${escape(ruling.title)}"><meta property="og:description" content="${escape(ruling.sentence)}">`,
  );
}

export function missingPage(): string {
  return page("No such case", '<h1>No such case</h1><p>Check the case number and <a href="/">try again</a>.</p>');
}

/** The case may well exist, so this must not say otherwise. */
export function closedPage(): string {
  return page(
    "Records room closed",
    "<h1>The records room is locked</h1><p>The clerk has gone to find the key. This page will try again in a few seconds.</p>",
    '<meta http-equiv="refresh" content="8">',
  );
}
