/** Runs written cases against the live AI, for judging the comedy: npm run rehearse -- clock knee */
import type { Appeal } from "./appeal.ts";
import { CourtCall } from "./call.ts";
import { chooseServices } from "./services.ts";
import type { Twist } from "./trial.ts";

const CASES: Record<string, string[]> = {
  clock: [
    "Uh yeah I'm suing my alarm clock, it ruins my life every single morning",
    "okay it was more like seven times",
    "that's not fair, I was asleep, I don't even remember hitting it",
    "I don't know, I changed jobs and I just don't really sleep anymore",
    "I guess I just want one decent night",
  ],
  mondays: [
    "Mondays. All of them.",
    "they just come out of nowhere",
    "okay they come every week but it feels personal",
    "no comment",
    "I want them abolished",
  ],
  cat: [
    "I'm suing my cat for emotional neglect. She only sits on me when I'm wearing black.",
    "I feed her four times a day!",
    "She has literally never said thank you",
    "ha, okay, that's true, I do talk to her more than to people",
    "since I moved here I guess. It's a quiet flat.",
  ],
  printer: [
    "my printer it says it's out of blue ink and I'm printing black and white",
    "why does it need blue",
    "I did not threaten it. I raised my voice.",
    "I needed one page. One. For a visa.",
    "just let me print",
  ],
  generator: [
    "I'm suing generators, for making so much noise",
    "the whole street is on, everybody's gen at the same time",
    "I have one too, but mine is small",
    "there's no light, what do you want me to do",
    "I just want to sleep one night with the fan on and hear nothing",
  ],
  neighbour: [
    "Good day, your honor. I'm suing my neighbors Generator, that thing don Dey make noise for the past 3 weeks in a row. Sorry for the pidgin, I'm agitated cos of lack of sleep. But my lord Shey e normal??? Where e even Dey see money buy fuel for this economy.",
    "My lord which food? I no even get light or energy to work cos I no Dey sleep. Not to talk of eat, that noise too much abeg",
    "My lord I no kick am o. Generator why you Dey lie like this na. I just tap am small with my leg ni o",
    "My lord na ordinary bathroom slippers o, e no really heavy like that. Bi like them Dey connive against me",
    "My lord e don reach 3 weeks since I sleep well o",
  ],
  battery: [
    "I'm suing iPhone battery",
    "My lord I no Dey run anything, na only WhatsApp",
    "My lord na only two voice notes I send o",
    "My lord na network dey add join, I no talk reach that",
    "My lord I want battery wey go last till night",
  ],
  // This caller has a good case and argues it well, so the court should be able to lose.
  umbrella: [
    "I'm suing my umbrella, it turned inside out the first time it ever rained",
    "it was a light drizzle, there was no wind at all, and I had it for one day",
    "I kept the receipt and the label, and the label says stormproof",
    "I held it exactly the way the picture on the label shows",
    "I just want it to admit it is not stormproof",
  ],
  toilet: [
    "Public toilets, for being so messed up",
    "I paid to enter and there was no water",
    "it wasn't me, I met it like that",
    "I didn't tell anybody, I just ran out",
    "they should just be clean, that's all",
  ],
  knee: ["My knee. It clicks every time I stand up, in front of people", "no I don't exercise, what has that got to do with it", "I did buy running shoes", "they're in the box", "I want it to be quiet in meetings"],
  socks: ["I'm suing socks, one always disappears", "I put two in the machine, I counted", "okay I didn't count", "I just wear odd ones now, nobody has noticed", "I want them all back"],
  gym: ["my gym membership, it takes my money every month", "I went in January", "I had a cold", "it's near my house, that's why I chose it", "I'll go tomorrow honestly"],
  traffic: ["I'm suing traffic, two hours every morning", "I leave at eight like everybody", "I can't leave earlier, I like my sleep", "I sing in the car if you must know", "I just want one free road"],
  autocorrect: ["autocorrect. It changed 'I'll be late' to 'I'll be latte' and I sent it to my whole team", "I don't check, who checks", "I kept it, they call me latte now", "I kind of like it", "an apology"],
  garri: ["I dey sue garri, e finish too fast", "na only me dey the house", "okay I dey soak am for night small", "with sugar and groundnut, na normal thing", "make e last one month abeg"],
  mirror: ["the mirror in my bathroom, it makes me look tired", "the lighting is different in there", "I only look for like ten minutes", "I just turned forty", "I want it to lie a bit"],
  plant: ["my plant died after two weeks, the label said unkillable", "I watered it, I think once", "it didn't say anything to me", "I named it Gerald", "I want a refund on Gerald"],
  sleep: ["I'm suing sleep, it never comes at night but it comes at three in the afternoon in meetings", "I only have coffee until six", "the meeting was about spreadsheets", "yes I snored", "I want them to swap"],
  wifi: ["my wifi drops whenever I'm winning", "I wasn't losing, I was about to win", "it works fine for emails, that's suspicious isn't it", "my little brother beats me anyway", "I want a rematch"],
  silent: ["um", "I don't know, what do people sue", "my chair I guess", "it squeaks", "make it stop"],
  clocks: ["Daylight saving time. It stole an hour from me", "I was late for my own dentist appointment", "well I did know, it's on the news every year", "I kept the hour in October, yes", "I want my hour back with interest"],
  desk: ["I'm suing my standing desk", "I've stood at it twice", "it goes up and down, that's all it does, it's very smug about it", "I keep laundry on it", "can you make it apologise to my back"],
  starter: ["my sourdough starter, it's holding me hostage", "I can't go on vacation because it needs feeding", "I named it Clint Yeastwood", "no I haven't made any bread", "what does it even want from me"],
  vacuum: ["my robot vacuum. It ate my charger and then it hid under the couch", "it wasn't hiding it was stuck? it's been under there since Tuesday", "I can hear it, sometimes, at night", "I put a hat on it once", "I want it to come out"],
  inbox: ["My inbox. Eleven thousand unread emails.", "they're mostly newsletters", "I signed up for a discount, one time, for socks", "I did buy the socks", "I just want to see zero, once"],
  keke: ["I'm suing keke, that small one with three legs", "the driver carry four of us for back, four", "me I sit for front with driver, half of my body dey outside", "I dey late na, wetin I go do", "make them add one more tyre"],
  boss: ["I want to sue my boss Kevin, he's an idiot", "fine, his emails then, the eleven pm ones", "he puts per my last email", "I answer them, yeah, in bed", "I'd like my evenings back"],
};

const APPEALS: Record<string, { appeal: Appeal; lines: string[] }> = {
  "appeal-generator": {
    appeal: {
      id: "588824", title: "The Plaintiff v. A Generator", thing: "the neighbour's generator", winner: "plaintiff", round: 1,
      reason: "Three weeks without sleep is not normal.", sentence: "The generator must rest from midnight.",
      quote: "I will rest when the fuel finish.",
    },
    lines: [
      "My lord that generator dey help everybody, na him dey charge the plaintiff phone sef",
      "Yes now, every evening e go come my house with extension",
      "That one na lie, the extension na my own",
      "Make the plaintiff pay for the light wey e don enjoy",
    ],
  },
  "appeal-battery": {
    appeal: {
      id: "588825", title: "The Plaintiff v. A Phone Battery", thing: "the phone battery", winner: "defendant", round: 1,
      reason: "Two voice notes took forty-four minutes.", sentence: "Screen off by ten and look at the ceiling.",
      quote: "Network no fit talk forty minutes for your mouth.",
    },
    lines: [
      "The box said all day battery life. All day. It dies at lunch.",
      "I have the box right here",
      "well he does talk a lot, I'll give you that",
      "a promise on a box is still a promise",
    ],
  },
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const services = chooseServices();
console.log(`Using ${services.name}`);
const chosen = process.argv.slice(2);

for (const name of chosen.length ? chosen : Object.keys(CASES)) {
  console.log(`\n===== ${name} =====`);
  const appealed = APPEALS[name];
  let decided = false;
  let ruling: Promise<unknown> = Promise.resolve(null);
  let firstWord = 0;
  let last = Date.now();
  let sounds: string[] = [];
  const call = new CourtCall({
    send: (message) => {
      last = Date.now();
      if (message.type === "play") sounds.push(message.source);
      if (message.type === "text" && !firstWord) firstWord = last;
    },
    brain: services.brain,
    soundUrl: (sound) => sound,
    ...(process.env.LEAN && { lean: process.env.LEAN as "plaintiff" | "defendant" }),
    ...(process.env.TWIST && { twist: process.env.TWIST as Twist }),
    onVerdict: (turns, appeal) => {
      decided = true;
      ruling = services.judgeRuling(turns, appeal).catch((error) => String(error));
    },
    timing: { msPerChar: 0, settleMs: 50, silenceMs: 600_000, stallMs: 600_000 },
  });
  console.log(`(twist: ${call.trial.twist}, the judge leans to the ${call.trial.tie})`);
  call.open(appealed?.appeal);
  for (const line of appealed?.lines ?? CASES[name] ?? []) {
    if (decided || call.ended) break;
    firstWord = 0;
    sounds = [];
    const asked = Date.now();
    console.log(`\nCALLER: ${line}`);
    call.handle({ type: "prompt", voicePrompt: line, last: true });
    while (!firstWord || call.busy) await wait(50);
    const done = last;
    const turn = call.turns.at(-1)!;
    const words = turn.spoken.map((s) => s.text).join(" ").split(/\s+/).length;
    if (turn.note) console.log(`  (note: ${turn.note.trim()})`);
    for (const speech of turn.spoken) console.log(`  ${speech.role}: ${speech.text.trim()}`);
    console.log(`  (${firstWord - asked} ms to first word, ${done - asked} ms in all, ${words} words, heard: ${sounds.join(", ")})`);
    await wait(Number(process.env.REHEARSE_PAUSE_MS) || 4_000);
  }
  console.log("\nCARD:", await ruling);
  call.dispose();
}
