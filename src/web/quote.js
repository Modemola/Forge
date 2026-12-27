// Lets a ruling card say its best line out loud, in the browser's own voice.
(() => {
  const synth = window.speechSynthesis;
  const buttons = document.querySelectorAll("button[data-quote]");
  if (!synth || !window.SpeechSynthesisUtterance) return;
  synth.getVoices(); // Some browsers only load their voices once asked.

  const PIDGIN = /\b(dey|dem|wey|abeg|una|wetin|sef|no fit|na|don)\b/i;
  let turn = 0;
  const say = (on) => document.dispatchEvent(new CustomEvent("speaking", { detail: on }));

  function voiceFor(quote, judge) {
    const english = synth.getVoices().filter((v) => /^en/i.test(v.lang));
    const nigerian = PIDGIN.test(quote) && english.find((v) => /^en[-_]NG/i.test(v.lang));
    return nigerian || english[judge ? 0 : 1 % (english.length || 1)] || null;
  }

  for (const button of buttons) {
    button.hidden = false;
    button.onclick = () => {
      const mine = ++turn;
      const { quote, by, gavel } = button.dataset;
      const judge = /judge/i.test(by);
      for (const other of buttons) other.textContent = other.dataset.label;
      synth.cancel();
      // Phones only allow speech that begins with a tap, so begin with silence.
      synth.speak(new SpeechSynthesisUtterance(" "));
      button.textContent = "Order in court...";

      let spoken = false;
      const speak = () => {
        if (spoken || mine !== turn) return;
        spoken = true;
        const speech = new SpeechSynthesisUtterance(quote);
        button.speech = speech; // Some browsers go quiet if this is thrown away early.
        speech.voice = voiceFor(quote, judge);
        speech.lang = speech.voice?.lang ?? "en";
        speech.pitch = judge ? 0.7 : 1.25;
        speech.rate = 0.95;
        speech.onstart = () => mine === turn && (button.textContent = "Speaking...", say(true));
        speech.onend = () => mine === turn && (button.textContent = "Hear it again", say(false));
        speech.onerror = () => mine === turn && (button.textContent = "No voice here. Try another browser");
        synth.speak(speech);
        // Some browsers never say that they finished, or never start.
        setTimeout(() => mine === turn && !/again|another/.test(button.textContent) && (button.textContent = "Hear it again", say(false)), 4000 + quote.length * 130);
      };
      const bang = new Audio(gavel);
      bang.onended = bang.onerror = speak;
      bang.play().catch(speak);
      setTimeout(speak, 1500);
    };
  }
})();
