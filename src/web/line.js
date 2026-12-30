// A line to the court that survives a phone changing networks. A phone often
// keeps a dead connection open without a word, so both sides number what they
// send, the court confirms what it hears, and whatever is missing is sent again.

const PATIENCE_MS = 5_000;
/** On a very slow network, longer than that, or a working line would be thrown away again and again. */
const MOST_MS = 15_000;
/** The first time, there is no trial to lose yet, so it can take longer. */
const FIRST_MS = 15_000;
const QUIET_MS = 4_000;
/** The court keeps a trial this long. */
const HOLD_MS = 60_000;
/** Our own endings: finished, full, and a trial the court no longer has. */
const FINAL = [1000, 1013, 4404];

export function openLine(url, { receive, lost, waiting }) {
  let socket;
  let id = "";
  let got = 0;
  let sent = 0;
  let unheard = [];
  let ready = false;
  let tries = 0;
  let over = false;
  let connecting;
  let lostAt = 0;
  let lastWord = 0;
  let patience = PATIENCE_MS;
  let began = 0;

  function connect() {
    began = Date.now();
    const mine = (socket = new WebSocket(id ? `${url}${url.includes("?") ? "&" : "?"}line=${id}&after=${got}` : url));
    connecting = id ? setTimeout(again, patience) : setTimeout(() => stop(1006), FIRST_MS);
    mine.onopen = () => {
      // The first time, the court has nothing to catch up on.
      if (mine === socket && !id) resend();
    };
    mine.onmessage = (event) => {
      if (mine !== socket || over) return;
      const message = JSON.parse(event.data);
      clearTimeout(connecting);
      lastWord = Date.now();
      if (message.type === "line") {
        const back = Boolean(id);
        id = message.id;
        tries = lostAt = 0;
        // What this took says how long an answer needs here.
        patience = Math.min(Math.max(PATIENCE_MS, 2 * (Date.now() - began)), MOST_MS);
        heard(message.heard);
        if (back) {
          resend();
          waiting(false);
        }
      } else if (message.type === "heard") heard(message.upTo);
      else if (!message.n || message.n > got) {
        got = message.n ?? got;
        receive(message);
      }
    };
    mine.onclose = (event) => {
      if (mine !== socket || over) return;
      if (!id || FINAL.includes(event.code)) return stop(event.code);
      again();
    };
  }

  const heard = (upTo) => (unheard = unheard.filter((one) => one.n > upTo));

  function resend() {
    ready = true;
    for (const one of unheard) {
      one.at = Date.now();
      socket.send(one.text);
    }
  }

  function again() {
    clearTimeout(connecting);
    if (lostAt) patience = Math.min(patience * 1.6, MOST_MS);
    const old = socket;
    socket = null;
    ready = false;
    // Not a goodbye, in case the court can still hear it.
    old?.close(4000);
    lostAt ||= Date.now();
    tries += 1;
    if (Date.now() - lostAt > HOLD_MS) return stop(1006);
    waiting(true);
    connecting = setTimeout(connect, tries === 1 ? 0 : Math.min(500 * tries, 3_000));
  }

  function stop(code) {
    close();
    lost(code);
  }

  function close() {
    over = true;
    clearInterval(watch);
    removeEventListener("online", hurry);
    clearTimeout(connecting);
    socket?.close(1000);
  }

  function send(message) {
    if (over) return;
    const n = ++sent;
    const one = { n, text: JSON.stringify({ ...message, n }), at: Date.now() };
    unheard.push(one);
    if (ready) socket.send(one.text);
  }

  const check = () => {
    if (!id || !ready) return;
    const now = Date.now();
    if (unheard.length) return now - unheard[0].at > patience && again();
    // The only way to find out that a line is dead is to say something on it.
    if (now - lastWord > QUIET_MS) send({ type: "info", name: "here" });
  };
  /** The phone says it has a network again, so there is no need to wait for the next try. */
  const hurry = () => {
    if (over || !lostAt || socket) return;
    clearTimeout(connecting);
    connect();
  };
  addEventListener("online", hurry);
  const watch = setInterval(check, 1_000);
  connect();
  /** `settled` is true once the court has everything we sent. */
  return { send, close, settled: () => ready && !unheard.length };
}
