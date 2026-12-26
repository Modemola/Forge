import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import twilio from "twilio";
import { WebSocketServer, type WebSocket } from "ws";
import type { Brain, Turn } from "./brain.ts";
import { CourtCall, type Inbound, type Outbound } from "./call.ts";
import { VOICES } from "./cast.ts";
import { escape, homePage, missingPage, rulingPage } from "./pages.ts";
import { RulingStore, SEALED, type Ruling } from "./ruling.ts";
import { MemoryStore } from "./memory.ts";
import { SOUNDS, type Sound } from "./sounds.ts";
import { BUSY, type Line } from "./script.ts";
import { chooseServices } from "./services.ts";

export type ServerConfig = {
  publicHost: string;
  phone: string;
  /** Null turns signature checks off, which is only allowed outside production. */
  authToken: string | null;
  maxCalls: number;
  maxPerNumber: number;
  brain: Brain;
  judgeRuling: (turns: Turn[]) => Promise<Ruling>;
  store: RulingStore;
  /** Without this, callers are never asked and never remembered. */
  memories: MemoryStore | null;
};

const RECONNECT_MS = 20_000;
const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

function farewell(id: string, host: string): Line[] {
  const words = [...id].map((d) => DIGITS[Number(d)]);
  const number = `${words.slice(0, 3).join(" ")}, ${words.slice(3).join(" ")}`;
  const site = host.replace(/:\d+$/, "").replaceAll("-", " dash ").replaceAll(".", " dot ");
  return [
    { role: "CLERK", text: `Your ruling is case ${number}. That's ${number}. Look it up at ${site}. All rise!` },
  ];
}

export function createCourt(config: ServerConfig) {
  const { publicHost, store, memories } = config;
  const live = new Map<string, CourtCall>();
  const reconnects = new Map<string, NodeJS.Timeout>();
  const salt = randomBytes(16);
  let day = "";
  let callsByNumber = new Map<string, number>();

  /** Counts calls per number using a hash whose key is never saved. */
  function overDailyLimit(from: string): boolean {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      callsByNumber = new Map();
    }
    const key = createHmac("sha256", salt).update(from).digest("base64");
    const count = (callsByNumber.get(key) ?? 0) + 1;
    callsByNumber.set(key, count);
    return count > config.maxPerNumber;
  }

  function signed(req: IncomingMessage, urls: string[], params: Record<string, string>): boolean {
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
<Response><Connect><ConversationRelay url="wss://${escape(publicHost)}/court" language="en-US" ttsProvider="ElevenLabs" voice="${escape(VOICES.CLERK)}" interruptible="speech" interruptSensitivity="medium" ignoreBackchannel="true" echoPromptFiltering="true" turnDetection="${process.env.TURN_DETECTION === "false" ? "false" : "true"}" applicationReconnect="true" events="speaker-events" hints="Your Honor,objection,not guilty,countersue"/></Connect></Response>`,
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
    if (url.pathname === "/") return reply(res, 200, "text/html", homePage(config.phone));
    if (url.pathname === "/health") return reply(res, 200, "text/plain", "ok");
    const sound = /^\/sounds\/(\w+)\.wav$/.exec(url.pathname)?.[1];
    if (sound && Object.hasOwn(SOUNDS, sound)) {
      res.writeHead(200, { "content-type": "audio/wav", "cache-control": "public, max-age=86400" });
      res.end(SOUNDS[sound as Sound]);
      return;
    }
    if (url.pathname === "/ruling") {
      const stored = await store.get((url.searchParams.get("id") ?? "").replace(/\D/g, ""));
      return stored
        ? reply(res, 200, "text/html", rulingPage(stored))
        : reply(res, 404, "text/html", missingPage());
    }
    reply(res, 404, "text/html", missingPage());
  }

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  http.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://court").pathname;
    const allowed =
      path === "/court" && signed(req, [`wss://${publicHost}/court`, `https://${publicHost}/court`], {});
    if (!allowed) {
      socket.end(`HTTP/1.1 ${path === "/court" ? "403 Forbidden" : "404 Not Found"}\r\nConnection: close\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => connect(ws));
  });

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

  async function begin(sessionId: string, from: string, send: (message: Outbound) => void): Promise<CourtCall> {
    const id = await store.reserve();
    const key = memories?.key(from) ?? null;
    const memory = key ? await memories!.get(key) : null;
    let ruling: Promise<Ruling> | null = null;
    const call = new CourtCall({
      send,
      brain: config.brain,
      farewell: farewell(id, publicHost),
      soundUrl: (sound) => `https://${publicHost}/sounds/${sound}.wav`,
      onVerdict: (turns) => {
        ruling = config.judgeRuling(turns).catch((error) => {
          console.error("Ruling failed:", error instanceof Error ? error.message : error);
          return SEALED;
        });
        ruling
          .then((card) => store.save(id, card))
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
        onForget: () => void memories!.forget(key),
      }),
    });
    const dispose = call.dispose.bind(call);
    call.dispose = () => {
      dispose();
      if (!ruling) void store.discard(id);
    };
    live.set(sessionId, call);
    call.open();
    return call;
  }

  return { http, live };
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
  if (production) {
    const missing = ["TWILIO_AUTH_TOKEN", "PUBLIC_HOST"].filter((name) => !process.env[name]);
    if (!services.live) missing.push("GEMINI_API_KEY, GROQ_API_KEY or ANTHROPIC_API_KEY");
    if (missing.length) throw new Error(`Set these before running in production: ${missing.join(", ")}`);
  } else {
    if (!authToken) console.warn("TWILIO_AUTH_TOKEN is not set, so callers are not verified. Development only.");
  }
  console.log(`The court is using ${services.name}`);
  const store = new RulingStore();
  // Development has no secret to protect phone numbers with, so it remembers nobody.
  const memories = authToken ? new MemoryStore(authToken) : null;
  const purge = () => void Promise.all([store.purge(), memories?.purge()]);
  purge();
  setInterval(purge, 24 * 60 * 60 * 1000).unref();
  createCourt({
    publicHost: process.env.PUBLIC_HOST || `localhost:${port}`,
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
