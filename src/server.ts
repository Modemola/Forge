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
import { RulingStore, SEALED, type Ruling } from "./ruling.ts";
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
};

const RECONNECT_MS = 20_000;
const PRACTICE_PER_VISITOR = 15;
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
  const reconnects = new Map<string, NodeJS.Timeout>();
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
    if (live.size >= config.maxCalls || overDailyLimit(params.From ?? "")) {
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
      console.error("Request failed:", error instanceof Error ? error.message : error);
      if (!res.headersSent) reply(res, 500, "text/plain", "Something went wrong");
    });
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://court");
    if (req.method === "POST" && url.pathname === "/voice") return answer(req, res);
    if (req.method !== "GET") return reply(res, 405, "text/plain", "Method not allowed");
    if (url.pathname === "/") return reply(res, 200, "text/html", homePage(config.phone, practicePerDay > 0, publicHost));
    if (practicePerDay > 0 && url.pathname === "/practice") return reply(res, 200, "text/html", practicePage(cleanThing(url.searchParams.get("sue") ?? ""), url.searchParams.has("appeal")));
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
    const path = new URL(req.url ?? "/", "http://court").pathname;
    if (path === "/practice" && practicePerDay > 0 && sameOrigin(req)) {
      sockets.handleUpgrade(req, socket, head, (ws) => practise(ws, visitor(req), new URL(req.url ?? "/", "http://court").searchParams));
      return;
    }
    const allowed =
      path === "/court" && signed(req, [`wss://${publicHost}/court`, `https://${publicHost}/court`], {});
    if (!allowed) {
      socket.end(`HTTP/1.1 ${path === "/court" ? "403 Forbidden" : "404 Not Found"}\r\nConnection: close\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => connect(ws));
  });

  /** A trial in the browser, with the browser standing in for Twilio. */
  function practise(ws: WebSocket, from: string, asked: URLSearchParams): void {
    const full =
      live.size >= config.maxCalls ||
      overDailyLimit(`practice:${from}`, PRACTICE_PER_VISITOR) ||
      overDailyLimit("practice", practicePerDay);
    if (full) return ws.close(1013, "The court is full right now. Please try again later.");

    const tell = (message: object) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    };
    let trial: CourtCall | null = null;
    let calm = false;
    const send = (message: Outbound) => {
      // When a caller says something serious, the page stops performing too.
      if (trial && trial.trial.care !== calm) tell({ type: "calm", on: (calm = trial.trial.care) });
      tell(message.type === "config" ? { type: "speaker", role: ROLE_OF.get(message.language.voice) } : message);
    };
    const sessionId = `practice-${randomBytes(12).toString("hex")}`;
    const started = begin(sessionId, "", send, (id) => tell({ type: "ruling", id }), asked.get("appeal") ?? "", cleanThing(asked.get("sue") ?? ""));
    void started.then((call) => (trial = call), () => {});
    started.catch((error) => {
      console.error("Could not start practice:", error);
      ws.close(1011);
    });
    ws.on("message", (data) => {
      let message: Inbound;
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      if (typeof message?.voicePrompt === "string") message.voicePrompt = message.voicePrompt.slice(0, 600);
      void started.then((call) => call.handle(message), () => {});
    });
    ws.on("close", () => {
      void started.then((call) => {
        call.dispose();
        live.delete(sessionId);
      }, () => {});
    });
    ws.on("error", (error) => console.warn("Practice socket error:", error.message));
  }

  function connect(ws: WebSocket): void {
    let sessionId = "";
    let call: CourtCall | null = null;
    const send = (message: Outbound) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    };

    ws.on("message", (data) => {
      let message: Inbound & { sessionId?: string; from?: string };
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      if (message.type !== "setup") return call?.handle(message);
      if (call || !message.sessionId) return;
      sessionId = message.sessionId;
      const existing = live.get(sessionId);
      if (existing && !existing.ended) {
        clearTimeout(reconnects.get(sessionId));
        reconnects.delete(sessionId);
        call = existing;
        call.attach(send);
        return;
      }
      void begin(sessionId, message.from ?? "", send).then((started) => {
        call = started;
        if (ws.readyState !== ws.OPEN) hangUp();
      }, (error) => {
        console.error("Could not start the call:", error);
        ws.close(1000);
      });
    });

    const hangUp = (code?: number) => {
      if (!call) return;
      const current = call;
      const finish = () => {
        current.dispose();
        if (live.get(sessionId) === current) live.delete(sessionId);
      };
      const dropped = code !== undefined && [1001, 1006, 1011, 1012, 1013].includes(code);
      if (!dropped || current.ended) return finish();
      // Twilio may reconnect after a drop, so keep the trial open briefly.
      current.attach(() => {});
      reconnects.set(sessionId, setTimeout(() => {
        reconnects.delete(sessionId);
        finish();
      }, RECONNECT_MS));
    };
    ws.on("close", (code) => hangUp(code));
    ws.on("error", (error) => console.warn("Socket error:", error.message));
  }

  async function begin(sessionId: string, from: string, send: (message: Outbound) => void, onDecided?: (id: string) => void, appealId = "", suing = ""): Promise<CourtCall> {
    const key = memories?.key(from) ?? null;
    const [id, memory] = await Promise.all([store.reserve(), key ? memories!.get(key) : null]);
    let ruling: Promise<Ruling> | null = null;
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
      // Anything worrying in that box is answered like speech, not read back as a joke.
      ...(onDecided && { opening: browserOpening(soundsSerious(suing) ? "" : suing), suing: appealing ? "" : suing }),
      soundUrl: (sound) => `${onDecided ? "" : `https://${publicHost}`}/sounds/${sound}.wav`,
      onVerdict: (turns, appeal) => {
        onDecided?.(id);
        ruling = config.judgeRuling(turns, appeal).catch((error) => {
          console.error("Ruling failed:", error instanceof Error ? error.message : error);
          return SEALED;
        });
        ruling
          .then((card) => store.save(id, card, appeal))
          .catch((error) => console.error("Could not save the ruling:", error));
      },
      ...(memory && { memory }),
      ...(key && {
        onRemember: () => {
          ruling
            ?.then((card) => {
              if (card === SEALED) return;
              const { title, winner, memory: greeting } = card;
              return memories!.save(key, { greeting, title, winner, twist: call.trial.twist, visits: (memory?.visits ?? 0) + 1 });
            })
            .catch((error) => console.error("Could not remember the caller:", error));
        },
        onForget: () => {
          memories!.forget(key).catch((error) => console.error("Could not forget the caller:", error));
        },
      }),
    });
    const dispose = call.dispose.bind(call);
    call.dispose = () => {
      dispose();
      if (!ruling) store.discard(id).catch((error) => console.error("Could not discard a case:", error));
    };
    live.set(sessionId, call);
    call.open(appealing ?? undefined);
    return call;
  }

  return { http, live };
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
  // The last address is the one our own host's proxy added.
  return String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() || req.socket.remoteAddress || "";
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 64 * 1024) throw new Error("Request body too large");
  }
  return body;
}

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
  const practicePerDay = Number(process.env.PRACTICE_CALLS_PER_DAY ?? 40) || 0;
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
    // Hosts ask politely before they stop a server, which leaves time to hand over anything unsent.
    process.once("SIGTERM", async () => {
      const deadline = Date.now() + 20_000;
      while (!(await Promise.all([vaults.rulings.flush(), vaults.memories.flush()])).every(Boolean) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
      process.exit(0);
    });
  } else if (production) {
    console.warn("UPSTASH_REDIS_REST_URL is not set, so rulings may be lost whenever this server restarts.");
  }
  const store = new RulingStore(vaults?.rulings);
  // Development has no secret to protect phone numbers with, so it remembers nobody.
  const memories = authToken ? new MemoryStore(authToken, vaults?.memories) : null;
  const purge = () => void Promise.all([store.purge(), memories?.purge()]).catch((error) => console.error("Could not clear old cases:", error));
  purge();
  setInterval(purge, 24 * 60 * 60 * 1000).unref();
  createCourt({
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
  }).http.listen(port, () => console.log(`Court is in session on port ${port}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
