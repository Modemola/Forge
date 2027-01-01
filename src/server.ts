import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import twilio from "twilio";
import { WebSocketServer, type WebSocket } from "ws";
import { asset, findAsset } from "./assets.ts";
import { spokenDigits, toAppeal, type Appeal } from "./appeal.ts";
import type { Brain, Turn } from "./brain.ts";
import { CourtCall, type Inbound, type Outbound } from "./call.ts";
import { VOICES, type Role } from "./cast.ts";
import { escape, closedPage, homePage, missingPage, practicePage, rulingPage } from "./pages.ts";
import { RulingStore, sealed, spokenWinner, type Ruling } from "./ruling.ts";
import { MemoryStore } from "./memory.ts";
import { chooseDatabase, RedisVault } from "./vault.ts";
import { SOUNDS, type Sound } from "./sounds.ts";
import { browserOpening, BUSY, cleanThing, soundsSerious, type Line } from "./script.ts";
import { chooseServices } from "./services.ts";

export type ServerConfig = {
  publicHost: string;
  phone: string;
  /** Null turns signature checks off, which is only allowed outside production. */
  authToken: string | null;
  maxCalls: number;
  maxPerNumber: number;
  brain: Brain;
  judgeRuling: (turns: Turn[], appeal?: Appeal) => Promise<Ruling>;
  store: RulingStore;
  /** Without this, callers are never asked and never remembered. */
  memories: MemoryStore | null;
  /** False when there is no way to check that calls come from Twilio. */
  phoneLine?: boolean;
  /** How many browser trials to allow in a day. Zero closes the practice courtroom. */
  practicePerDay?: number;
  /** How long a browser trial waits for a lost connection to come back. */
  holdMs?: number;
};

const RECONNECT_MS = 20_000;
/** Mobile networks often put many people behind one address. */
const PRACTICE_PER_VISITOR = 60;
const PING_MS = 30_000;
/** How long a browser trial waits for somebody whose connection dropped. */
const HOLD_MS = 60_000;
/** A page sends a message or two a second. Many more than that is somebody trying to break the court. */
const MESSAGES_PER_SECOND = 30;
const MESSAGE_BURST = 150;
/** All that one trial can say, which is several times more than the longest one has. */
const MAX_SAID_CHARS = 4_000_000;
/** The same pace of speech that the call uses. */
const MS_PER_CHAR = 65;
/** Long enough for the page to hear that the trial is over and hang up first. */
const LINGER_MS = 5_000;
const ROLE_OF = new Map(Object.entries(VOICES).map(([role, voice]) => [voice, role as Role]));

function farewell(id: string, host: string): Line[] {
  const number = spokenDigits(id);
  const site = host.replace(/:\d+$/, "").replaceAll("-", " dash ").replaceAll(".", " dot ");
  return [
    { role: "CLERK", text: `Your ruling is case ${number}. That's ${number}. Look it up at ${site}. And if anyone you know thinks the judge got it wrong, tell them to call and appeal. All rise!` },
  ];
}

/** In the browser, the ruling is one tap away. */
const BROWSER_FAREWELL: Line[] = [
  { role: "CLERK", text: "Your ruling is typed up! If anyone you know thinks the judge got it wrong, send it to them. They can appeal. All rise!" },
];

export function createCourt(config: ServerConfig) {
  const { publicHost, store, memories, phoneLine = true, practicePerDay = 0 } = config;
  const live = new Map<string, CourtCall>();
  /** Trials that are about to start. They need a place too. */
  let starting = 0;
  const visitors = new Map<string, number>();
  /** Browser trials by the name of their line, so that a page can come back to its own. */
  const desks = new Map<string, { join: (ws: WebSocket, after: number) => void }>();
  /** Which socket each call is using. After a reconnection, the old one no longer matters. */
  const lines = new WeakMap<CourtCall, WebSocket>();
  /** Phone calls whose line dropped, with whatever was said to nobody in the meantime. */
  const reconnects = new Map<string, { call: CourtCall; missed: Outbound[]; timer: NodeJS.Timeout }>();
  /** Rulings still being written, each with a way to file something if we have to stop. */
  const unfinished = new Map<string, { done: Promise<unknown>; giveUp: () => Promise<unknown> }>();
  const full = () => live.size + starting >= config.maxCalls;
  const salt = randomBytes(16);
  let day = "";
  let callsByNumber = new Map<string, number>();

  /** Counts calls per number using a hash whose key is never saved. */
  function overDailyLimit(from: string, limit = config.maxPerNumber): boolean {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      callsByNumber = new Map();
    }
    const key = createHmac("sha256", salt).update(from).digest("base64");
    const count = (callsByNumber.get(key) ?? 0) + 1;
    callsByNumber.set(key, count);
    return count > limit;
  }

  function signed(req: IncomingMessage, urls: string[], params: Record<string, string>): boolean {
    if (!phoneLine) return false;
    if (config.authToken === null) return true;
    const signature = req.headers["x-twilio-signature"];
    if (typeof signature !== "string") return false;
    return urls.some((url) => twilio.validateRequest(config.authToken!, signature, url, params));
  }

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
    if (!signed(req, [`https://${publicHost}/voice`], params)) return reply(res, 403, "text/plain", "Forbidden");
    if (full() || overDailyLimit(params.From ?? "")) {
      return reply(res, 200, "text/xml", `<Response><Say>${escape(BUSY)}</Say><Hangup/></Response>`);
    }
    reply(
      res,
      200,
      "text/xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<Response><Connect><ConversationRelay url="wss://${escape(publicHost)}/court" language="en-US" ttsProvider="ElevenLabs" voice="${escape(VOICES.CLERK)}" interruptible="speech" interruptSensitivity="medium" ignoreBackchannel="true" echoPromptFiltering="true" turnDetection="${process.env.TURN_DETECTION === "false" ? "false" : "true"}" applicationReconnect="true" dtmfDetection="true" events="speaker-events" hints="Your Honor,objection,not guilty,countersue"/></Connect></Response>`,
    );
  }

  const http = createServer((req, res) => {
    route(req, res).catch((error) => {
      if (error instanceof TooLarge && !res.headersSent) return reply(res, 413, "text/plain", "Too large");
      console.error("Request failed:", error instanceof Error ? error.message : error);
      if (!res.headersSent) reply(res, 500, "text/plain", "Something went wrong");
    });
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = address(req);
    if (!url) return reply(res, 400, "text/plain", "Bad request");
    if (req.method === "POST" && url.pathname === "/voice") return answer(req, res);
    // Uptime checkers ask with HEAD. Node leaves out the body by itself.
    if (req.method !== "GET" && req.method !== "HEAD") return reply(res, 405, "text/plain", "Method not allowed");
    if (url.pathname === "/") return reply(res, 200, "text/html", homePage(config.phone, practicePerDay > 0, publicHost));
    if (practicePerDay > 0 && url.pathname === "/practice") return reply(res, 200, "text/html", practicePage(thingToShow(url.searchParams.get("sue") ?? ""), url.searchParams.has("appeal")));
    const file = findAsset(url.pathname);
    if (file) {
      const small = file.gzip && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
      res.writeHead(200, {
        "content-type": file.type,
        // An old address still works after an update, but only the current one may be kept.
        "cache-control": url.pathname.startsWith(asset("")) ? "public, max-age=31536000, immutable" : "no-cache",
        "x-content-type-options": "nosniff",
        vary: "accept-encoding",
        ...(small && { "content-encoding": "gzip" }),
      });
      res.end(small ? file.gzip : file.body);
      return;
    }
    if (url.pathname === "/health") return reply(res, 200, "text/plain", "ok");
    const sound = /^\/sounds\/(\w+)\.wav$/.exec(url.pathname)?.[1];
    if (sound && Object.hasOwn(SOUNDS, sound)) {
      res.writeHead(200, { "content-type": "audio/wav", "cache-control": "public, max-age=86400" });
      res.end(SOUNDS[sound as Sound]);
      return;
    }
    if (url.pathname === "/ruling") {
      const wanted = (url.searchParams.get("id") ?? "").replace(/\D/g, "");
      const stored = await store.get(wanted).catch((error) => {
        console.error("Could not look up a ruling:", error instanceof Error ? error.message : error);
        return "closed" as const;
      });
      if (stored === "closed") return reply(res, 503, "text/html", closedPage());
      return stored
        ? reply(res, 200, "text/html", rulingPage(stored, config.phone, practicePerDay > 0, publicHost))
        : reply(res, 404, "text/html", missingPage());
    }
    reply(res, 404, "text/html", missingPage());
  }

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  http.on("upgrade", (req, socket, head) => {
    // Without this, somebody hanging up at the wrong moment would stop the whole court.
    socket.on("error", () => socket.destroy());
    const url = address(req);
    const path = url?.pathname;
    if (url && path === "/practice" && practicePerDay > 0 && sameOrigin(req)) {
      sockets.handleUpgrade(req, socket, head, (ws) => practise(ws, visitor(req), url.searchParams));
      return;
    }
    const allowed =
      path === "/court" && signed(req, [`wss://${publicHost}/court`, `https://${publicHost}/court`], {});
    if (!allowed) {
      socket.once("finish", () => socket.destroy());
      socket.end(`HTTP/1.1 ${path === "/court" ? "403 Forbidden" : "404 Not Found"}\r\nConnection: close\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => connect(ws));
  });

  /** A trial in the browser, with the browser standing in for Twilio. */
  function practise(ws: WebSocket, from: string, asked: URLSearchParams): void {
    ws.on("error", (error) => console.warn("Practice socket error:", error.message));
    const wanted = asked.get("line");
    if (wanted) {
      const desk = desks.get(wanted);
      return desk ? desk.join(ws, Math.max(0, Number(asked.get("after")) || 0)) : ws.close(4404, "That trial is over.");
    }
    const mine = visitors.get(from) ?? 0;
    const refused =
      full() ||
      // Nobody may fill the court on their own.
      mine >= Math.max(2, Math.ceil(config.maxCalls / 2)) ||
      overDailyLimit(`practice:${from}`, PRACTICE_PER_VISITOR) ||
      overDailyLimit("practice", practicePerDay);
    if (refused) return ws.close(1013, "The court is full right now. Please try again later.");

    visitors.set(from, mine + 1);
    const id = randomBytes(12).toString("hex");
    /** Everything said so far. A page that lost its connection asks for the part it missed. */
    const said: string[] = [];
    let size = 0;
    let heard = 0;
    let allowance = MESSAGE_BURST;
    let counted = Date.now();
    let line = ws;
    let trial: CourtCall | null = null;
    let there = true;
    let holding: NodeJS.Timeout | undefined;
    let giveUp: NodeJS.Timeout | undefined;

    const pass = (text: string) => {
      if (line.readyState === line.OPEN) line.send(text);
    };
    const tell = (message: object) => {
      const text = JSON.stringify({ ...message, n: said.length + 1 });
      said.push(text);
      size += text.length;
      pass(text);
      if (size > MAX_SAID_CHARS) expel();
    };
    // A phone that loses its signal says nothing, and would keep its place for a long time.
    const pings = setInterval(() => {
      if (!there) return line.terminate();
      there = false;
      if (line.readyState === line.OPEN) line.ping();
    }, PING_MS);
    const leave = () => {
      if (!desks.delete(id)) return;
      clearInterval(pings);
      clearInterval(holding);
      clearTimeout(giveUp);
      const left = (visitors.get(from) ?? 1) - 1;
      if (left) visitors.set(from, left);
      else visitors.delete(from);
      started.then((call) => call.dispose()).catch(() => {});
    };
    const expel = () => {
      line.close(1008);
      leave();
    };
    const join = (next: WebSocket, after: number) => {
      const old = line;
      line = next;
      there = true;
      clearInterval(holding);
      clearTimeout(giveUp);
      if (old !== next) old.terminate();
      pass(JSON.stringify({ type: "line", id, heard }));
      for (const text of said.slice(after)) pass(text);
      if (trial?.ended) setTimeout(() => next.close(1000), LINGER_MS).unref();
      next.on("pong", () => (there = true));
      next.on("message", (data) => {
        const message = understand(data);
        if (line !== next || !desks.has(id)) return;
        const now = Date.now();
        allowance = Math.min(MESSAGE_BURST, allowance + ((now - counted) / 1_000) * MESSAGES_PER_SECOND) - 1;
        counted = now;
        if (allowance < 0) return expel();
        // Only Twilio reports errors. From a page, it would be a way to write in our logs.
        if (!message || message.type === "error") return;
        if (Number.isSafeInteger(message.n)) {
          const repeated = message.n! <= heard;
          heard = Math.max(heard, message.n!);
          pass(JSON.stringify({ type: "heard", upTo: heard }));
          if (repeated) return;
        }
        if (message.voicePrompt) message.voicePrompt = message.voicePrompt.slice(0, 1_500);
        if (message.utteranceUntilInterrupt) message.utteranceUntilInterrupt = message.utteranceUntilInterrupt.slice(0, 4_000);
        started.then((call) => {
          const honoured = !call.closing;
          call.handle(message);
          // Words may still be on their way. This tells the page which of them no longer count.
          if (message.type === "interrupt") tell({ type: "interrupted", honoured });
        }).catch(() => {});
      });
      next.on("close", (code) => {
        if (line !== next || !desks.has(id)) return;
        // Leaving the page is on purpose. Anything else may be a phone changing networks.
        if ([1000, 1001, 1005, 1011].includes(code)) return leave();
        // Nobody can answer while they are away, so it does not count as silence.
        holding = setInterval(() => {
          started.then((call) => call.handle({ type: "prompt", voicePrompt: "...", last: false })).catch(() => {});
        }, 3_000);
        giveUp = setTimeout(leave, config.holdMs ?? HOLD_MS);
      });
    };

    let calm = false;
    const send = (message: Outbound) => {
      // When a caller says something serious, the page stops performing too.
      if (trial && trial.trial.care !== calm) tell({ type: "calm", on: (calm = trial.trial.care) });
      tell(message.type === "config" ? { type: "speaker", role: ROLE_OF.get(message.language.voice) } : message);
      if (message.type === "end") setTimeout(() => line.close(1000), LINGER_MS).unref();
    };
    const started = begin(`practice-${id}`, "", send, (ruling) => tell({ type: "ruling", id: ruling }), asked.get("appeal") ?? "", cleanThing(asked.get("sue") ?? ""));
    desks.set(id, { join });
    join(ws, 0);
    void started.then((call) => {
      trial = call;
      if (call.trial.care) tell({ type: "calm", on: (calm = true) });
    }, () => {});
    started.catch((error) => {
      console.error("Could not start practice:", error);
      line.close(1011);
      leave();
    });
  }

  function connect(ws: WebSocket): void {
    let sessionId = "";
    let call: CourtCall | null = null;
    let begun = false;
    const send = (message: Outbound) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    };

    ws.on("message", (data) => {
      const message = understand(data);
      if (!message) return;
      if (message.type !== "setup") return call?.handle(message);
      if (begun || !message.sessionId) return;
      begun = true;
      sessionId = message.sessionId;
      const dropped = reconnects.get(sessionId);
      const existing = dropped?.call ?? live.get(sessionId);
      if (existing && (dropped || !existing.ended)) {
        clearTimeout(dropped?.timer);
        reconnects.delete(sessionId);
        call = existing;
        lines.set(call, ws);
        catchUp(send, dropped?.missed ?? []);
        if (!call.ended) call.attach(send);
        return;
      }
      // Several people may have been let in before the first of them got this far.
      if (full()) return catchUp(send, [{ type: "text", token: BUSY, last: true, interruptible: false }, { type: "end" }]);
      void begin(sessionId, message.from ?? "", send).then((started) => {
        call = started;
        lines.set(call, ws);
        if (ws.readyState !== ws.OPEN) hangUp();
      }, (error) => {
        console.error("Could not start the call:", error);
        ws.close(1000);
      });
    });

    const hangUp = (code?: number) => {
      if (!call || lines.get(call) !== ws) return;
      const current = call;
      const finish = () => current.dispose();
      const dropped = code !== undefined && [1001, 1006, 1011, 1012, 1013].includes(code);
      if (!dropped || current.ended) return finish();
      // Twilio may reconnect after a drop, so keep the trial open briefly.
      const missed: Outbound[] = [];
      current.attach((message) => missed.push(message));
      const timer = setTimeout(() => {
        reconnects.delete(sessionId);
        finish();
      }, RECONNECT_MS);
      reconnects.set(sessionId, { call: current, missed, timer });
    };
    ws.on("close", (code) => hangUp(code));
    ws.on("error", (error) => console.warn("Socket error:", error.message));
  }

  /** Says what the caller missed, and leaves time to hear it before the call ends. */
  function catchUp(send: (message: Outbound) => void, missed: Outbound[]): void {
    let chars = 0;
    for (const message of missed) {
      if (message.type === "end") setTimeout(() => send(message), chars * MS_PER_CHAR + 1_000).unref();
      else send(message);
      if (message.type === "text") chars += message.token.length;
    }
  }

  /** Keeps a place for the trial from the moment it is asked for. */
  async function begin(...details: Parameters<typeof prepare>): Promise<CourtCall> {
    starting += 1;
    try {
      return await prepare(...details);
    } finally {
      starting -= 1;
    }
  }

  async function prepare(sessionId: string, from: string, send: (message: Outbound) => void, onDecided?: (id: string) => void, appealId = "", suing = ""): Promise<CourtCall> {
    const key = memories?.key(from) ?? null;
    const [id, memory] = await Promise.all([store.reserve(), key ? memories!.get(key) : null]);
    let ruling: Promise<Ruling> | null = null;
    let written = false;
    let finished: Ruling | null = null;
    let forgotten = false;
    let filing: Promise<unknown> = Promise.resolve();
    const findCase = async (wanted: string) => {
      const stored = await store.latest(wanted);
      return stored && toAppeal(stored);
    };
    const appealing = appealId ? await findCase(appealId).catch(() => null) : null;
    const call = new CourtCall({
      send,
      findCase,
      brain: config.brain,
      farewell: onDecided ? BROWSER_FAREWELL : farewell(id, publicHost),
      ...(onDecided && { opening: browserOpening(suing), suing: appealing ? "" : suing }),
      soundUrl: (sound) => `${onDecided ? "" : `https://${publicHost}`}/sounds/${sound}.wav`,
      onVerdict: (live, appeal) => {
        onDecided?.(id);
        // Whatever is said from here on is not part of the case, and never goes on the card.
        const turns = structuredClone(live);
        const announced = spokenWinner(turns, appeal);
        const blank = sealed(turns, appeal);
        ruling = config.judgeRuling(turns, appeal).then((card) => {
          written = true;
          // The card must agree with what everybody heard.
          return (finished = { ...card, winner: announced ?? card.winner });
        }).catch((error) => {
          console.error("Ruling failed:", error instanceof Error ? error.message : error);
          return blank;
        });
        const done = ruling
          .then((card) => store.save(id, card, appeal))
          .catch((error) => console.error("Could not save the ruling:", error))
          .finally(() => unfinished.delete(id));
        unfinished.set(id, { done, giveUp: () => store.save(id, finished ?? blank, appeal) });
      },
      ...(memory && { memory }),
      ...(key && {
        onRemember: () => {
          if (!ruling) return;
          filing = ruling
            .then((card) => {
              if (!written || forgotten) return;
              const { title, winner, memory: greeting } = card;
              return memories!.save(key, { greeting, title, winner, twist: call.trial.twist });
            })
            .catch((error) => console.error("Could not remember the caller:", error));
        },
        onForget: () => {
          forgotten = true;
          // Anything already on its way to the file has to land first.
          filing.then(() => memories!.forget(key)).catch((error) => console.error("Could not forget the caller:", error));
        },
      }),
    });
    const dispose = call.dispose.bind(call);
    let gone = false;
    call.dispose = () => {
      if (gone) return;
      gone = true;
      dispose();
      // Whoever is next can have this place now, even if this socket stays open.
      if (live.get(sessionId) === call) live.delete(sessionId);
      if (!ruling) store.discard(id).catch((error) => console.error("Could not discard a case:", error));
    };
    live.set(sessionId, call);
    call.open(appealing ?? undefined);
    return call;
  }

  /** Before the server stops: gives rulings a moment to be written, then files a plain card for the rest. */
  async function settle(ms: number): Promise<void> {
    const all = Promise.all([...unfinished.values()].map((one) => one.done));
    await Promise.race([all, new Promise((resolve) => setTimeout(resolve, ms))]);
    await Promise.all([...unfinished.values()].map((one) => one.giveUp().catch(() => {})));
  }

  return { http, live, settle };
}

/** Nothing worrying goes up in lights over the door. */
function thingToShow(asked: string): string {
  const thing = cleanThing(asked);
  return soundsSerious(thing) ? "" : thing;
}

/** Null if the address makes no sense, which happens when strangers poke at a server. */
function address(req: IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? "/", "http://court");
  } catch {
    return null;
  }
}

/** Anybody can send anything, so only fields of the right type get through. */
function understand(data: unknown): (Inbound & { sessionId?: string; from?: string; n?: number }) | null {
  let message: unknown;
  try {
    message = JSON.parse(String(data));
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null || Array.isArray(message)) return null;
  const wordy = ["type", "voicePrompt", "utteranceUntilInterrupt", "name", "digit", "description", "sessionId", "from"];
  return Object.fromEntries(Object.entries(message).filter(([key, value]) => !wordy.includes(key) || typeof value === "string"));
}

/** Stops other websites from running trials on our AI allowance. */
function sameOrigin(req: IncomingMessage): boolean {
  try {
    return new URL(req.headers.origin ?? "").host === req.headers.host;
  } catch {
    return false;
  }
}

function visitor(req: IncomingMessage): string {
  // Our host adds its own proxies to the end of the list, so the last one is shared by everybody.
  // The first can be made up, but then the limit for the whole day still holds.
  const first = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]!.trim();
  return String(req.headers["cf-connecting-ip"] ?? "") || first || req.socket.remoteAddress || "";
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 64 * 1024) throw new TooLarge();
  }
  return body;
}

class TooLarge extends Error {}

function reply(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, {
    "content-type": `${type}; charset=utf-8`,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(body);
}

function main(): void {
  const production = process.env.NODE_ENV === "production";
  const authToken = process.env.TWILIO_AUTH_TOKEN || null;
  const services = chooseServices();
  const port = Number(process.env.PORT) || 8080;
  // Render sets its own host name.
  const publicHost = process.env.PUBLIC_HOST || process.env.RENDER_EXTERNAL_HOSTNAME || "";
  const practicePerDay = Number(process.env.PRACTICE_CALLS_PER_DAY ?? 200) || 0;
  const phoneLine = Boolean(authToken) || !production;
  if (production) {
    const missing: string[] = [];
    if (!publicHost) missing.push("PUBLIC_HOST");
    if (!authToken && !practicePerDay) missing.push("TWILIO_AUTH_TOKEN");
    if (!services.live) missing.push("GEMINI_API_KEY, GROQ_API_KEY or ANTHROPIC_API_KEY");
    if (missing.length) throw new Error(`Set these before running in production: ${missing.join(", ")}`);
  } else {
    if (!authToken) console.warn("TWILIO_AUTH_TOKEN is not set, so callers are not verified. Development only.");
  }
  if (!phoneLine) console.warn("TWILIO_AUTH_TOKEN is not set, so the phone line is closed. Browser practice only.");
  console.log(`The court is using ${services.name}`);
  const database = chooseDatabase();
  const vaults = database && { rulings: new RedisVault(database, "ruling:"), memories: new RedisVault(database, "caller:") };
  if (vaults) {
    vaults.rulings.get("check").then(
      () => console.log("Rulings are kept in the database"),
      (error) => console.error("The database is not answering. Check its address and token:", error.message),
    );
  } else if (production) {
    console.warn("UPSTASH_REDIS_REST_URL is not set, so rulings may be lost whenever this server restarts.");
  }
  const store = new RulingStore(vaults?.rulings);
  // Development has no secret to protect phone numbers with, so it remembers nobody.
  const memories = authToken ? new MemoryStore(authToken, vaults?.memories) : null;
  const purge = () => void Promise.all([store.purge(), memories?.purge()]).catch((error) => console.error("Could not clear old cases:", error));
  purge();
  setInterval(purge, 24 * 60 * 60 * 1000).unref();
  const court = createCourt({
    publicHost: publicHost || `localhost:${port}`,
    phoneLine,
    practicePerDay,
    phone: process.env.PHONE_NUMBER || "",
    authToken,
    maxCalls: Number(process.env.MAX_CONCURRENT_CALLS) || 10,
    maxPerNumber: Number(process.env.MAX_CALLS_PER_NUMBER_PER_DAY) || 20,
    brain: services.brain,
    judgeRuling: services.judgeRuling,
    store,
    memories,
  });
  court.http.listen(port, () => console.log(`Court is in session on port ${port}`));
  // Hosts ask politely before they stop a server, which leaves time to file anything unfinished.
  process.once("SIGTERM", async () => {
    const deadline = Date.now() + 20_000;
    await court.settle(12_000);
    while (vaults && !(await Promise.all([vaults.rulings.flush(), vaults.memories.flush()])).every(Boolean) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    process.exit(0);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
