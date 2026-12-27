// A line to the court that survives a phone changing networks. A phone often
// keeps a dead connection open without a word, so both sides number what they
// send, the court confirms what it hears, and whatever is missing is sent again.

const PATIENCE_MS = 5_000;
const TRIES = 10;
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

  function connect() {
    const mine = (socket = new WebSocket(id ? `${url}${url.includes("?") ? "&" : "?"}line=${id}&after=${got}` : url));
    if (id) connecting = setTimeout(() => again(), PATIENCE_MS);
    mine.onopen = () => {
      // The first time, the court has nothing to catch up on.
      if (mine === socket && !id) resend();
    };
    mine.onmessage = (event) => {
      if (mine !== socket || over) return;
      const message = JSON.parse(event.data);
      if (message.type === "line") {
        clearTimeout(connecting);
        const back = Boolean(id);
        id = message.id;
        tries = 0;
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
    const old = socket;
    socket = null;
    ready = false;
    // Not a goodbye, in case the court can still hear it.
    old?.close(4000);
    if (++tries > TRIES) return stop(1006);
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
    if (id && ready && unheard.length && Date.now() - unheard[0].at > PATIENCE_MS) again();
  };
  const watch = setInterval(check, 1_000);
  connect();
  /** `settled` is true once the court has everything we sent. */
  return { send, close, settled: () => ready && !unheard.length };
}
