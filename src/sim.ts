/** Play a trial by text. Start a line with "!" to talk over the court. */
import { createInterface } from "node:readline";
import { CourtCall, type Outbound } from "./call.ts";
import { VOICES } from "./cast.ts";
import { chooseServices } from "./services.ts";

const services = chooseServices(process.argv.includes("--scripted") ? {} : process.env);
console.log(`(The court is using ${services.name}.)
`);

const roles = new Map(Object.entries(VOICES).map(([role, voice]) => [voice, role]));
let speaker = "";
let fresh = true;
let askedAt = 0;
let filing: Promise<void> = Promise.resolve();

function show(message: Outbound): void {
  if (message.type === "config") speaker = roles.get(message.language.voice) ?? "?";
  if (message.type === "text") {
    if (fresh) {
      const delay = askedAt ? ` (${Date.now() - askedAt} ms)` : "";
      askedAt = 0;
      process.stdout.write(`${speaker}${delay}: `);
    }
    process.stdout.write(message.token);
    fresh = message.last;
    if (message.last) process.stdout.write("\n");
  }
  if (message.type === "play") console.log(`(${message.source})`);
  if (message.type === "end") {
    input.close();
    void filing;
  }
}

const input = createInterface({ input: process.stdin });
const call = new CourtCall({
  send: show,
  brain: services.brain,
  onVerdict: (turns) => {
    filing = services.judgeRuling(turns).then(
      (ruling) => console.log("\nRULING CARD\n", ruling),
      (error) => console.error("Ruling failed:", error),
    );
  },
  // Text appears at once, so there is no audio to wait for.
  soundUrl: (sound) => sound,
  onRemember: () => console.log("(The court will remember this caller.)"),
  timing: { msPerChar: 0, silenceMs: 120_000, settleMs: 50, answerMs: 60_000 },
});
call.open();

input.on("line", (line) => {
  let said = line.trim();
  if (!said) return;
  if (said.startsWith("!")) {
    said = said.slice(1).trim();
    call.handle({ type: "interrupt", utteranceUntilInterrupt: "" });
  }
  askedAt = Date.now();
  call.handle({ type: "prompt", voicePrompt: said, last: true });
});
input.on("close", () => call.dispose());
