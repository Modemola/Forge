import { speechFor } from "./voices.js";

// Lets a ruling card say its best line out loud, in the browser's own voice.
(() => {
  const synth = window.speechSynthesis;
  const buttons = document.querySelectorAll("button[data-quote]");
  if (!synth || !window.SpeechSynthesisUtterance) return;

  let turn = 0;
  const say = (on) => document.dispatchEvent(new CustomEvent("speaking", { detail: on }));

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
        const speech = speechFor(judge ? "JUDGE" : "DEFENDANT", quote);
        button.speech = speech; // Some browsers go quiet if this is thrown away early.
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
