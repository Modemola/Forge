# Sue Anything

Phone a courtroom and sue anything: your alarm clock, your knee, Mondays. Whatever you sue takes the stand and defends itself, and a judge gives a verdict in about three minutes.

Built for the Twilio Voice AI Hackathon, Track 2 (The Voice-First NPC), with Twilio Conversation Relay.

## How it works

```
caller <-> Twilio Conversation Relay <-> this server <-> AI model
           (speech to text, voices)      (the trial)     (the lines)
```

- **One call, four voices.** The AI writes a script with speaker markers. The server splits it as it streams and changes the voice before each speaker (`src/stage-parser.ts`, `src/call.ts`).
- **A trial with a shape.** Code decides the stage: testimony, cross-examination, surprise witness, a sincere moment, verdict. The AI writes the lines (`src/trial.ts`, `src/script.ts`).
- **Interruptions count.** If you talk over the court, it stops, remembers only what you actually heard, and may hold you in contempt.
- **It knows when to stop joking.** If a caller sounds in distress, the comedy pauses, and the clerk checks on them and points to real help.
- **No two trials alike.** Midway, something changes: a surprise witness, a witness who switches sides, a countersuit, a settlement offer, or a judge with the same problem at home.
- **You can win.** In about half of trials the judge leans your way and only needs an excuse. In the rest, bring evidence.
- **Anyone can appeal.** A ruling card invites its reader to call, give the case number by voice or keypad, and speak for whichever side lost. The judge can overturn the verdict, and that can be appealed too.
- **The judge remembers you, if you agree.** Say yes after a verdict, and next time the judge greets you with your last case.
- **No dead air.** Papers rustle and the clerk whispers while the AI thinks.
- **A ruling to share.** Each verdict gets a case number and a web page.

## Try it by text

Needs Node 22.18 or newer.

```sh
npm install
cp .env.example .env   # add a free GEMINI_API_KEY, or leave it empty for canned lines
npm run sim
```

`npm run rehearse` plays written cases against the live AI, which is how the comedy is tuned.

Type what the caller says. Start a line with `!` to talk over the court.

## Play in the browser

`npm start`, then open `http://localhost:8080/practice`. It uses the browser's own voices and speech recognition, so it needs no Twilio account. Chrome works best.

To put it online for free, create a Blueprint on [Render](https://render.com) from this repository and enter a `GEMINI_API_KEY`. Free hosts wipe their disks on every restart, so to keep rulings, also enter the REST address and token of a free [Upstash](https://upstash.com) Redis database. If that database is down, trials carry on and the rulings are sent once it returns. The phone line stays closed until `TWILIO_AUTH_TOKEN` is set.

## Take real calls

1. In the Twilio Console, accept the AI features addendum under Voice settings, and buy a voice number. Conversation Relay needs an upgraded account.
2. Fill in `.env`: an AI key (Gemini, Groq or Anthropic), `TWILIO_AUTH_TOKEN`, `PUBLIC_HOST` and `PHONE_NUMBER`.
3. Run `npm start` on a host with HTTPS. A `Dockerfile` is included.
4. Set the number's incoming call webhook to `https://YOUR_HOST/voice` (POST).

## The courtroom on screen

`src/web/` holds the browser version, with no framework and no build step. Every character and the whole courtroom are 3D models written in code (`tools/models.js`), lit and photographed once by `tools/render.mjs`, so a phone only ever moves small pictures. `cast.js` picks a character from what the caller says and draws a live face on it: eyelids, brows, and a mouth that follows the words. `stage.js` moves the camera, faces and gavel, using only transforms and opacity so that cheap phones keep up. Stage directions such as `[sighs]` change the speaker's face. When a caller says something serious, the room dims and the jokes stop there too. The fonts are Bowlby One and Rubik (SIL Open Font License, see `src/web/FONTS-LICENSE.txt`).

## Privacy

Transcripts are held in memory during a call and sent to the AI service you configure to write the lines and the ruling card. Free tiers may use what they receive to improve their products, so check the terms. The server saves only the ruling card, for 60 days, and never saves phone numbers. If a caller says yes to being remembered, it also keeps one joke, the case title and who won, for 60 days, under a keyed hash of their number. Saying "forget me" on any call deletes it. Nothing is remembered from a call that turned serious. Anyone who has a case number can open its ruling.

## Tests

```sh
npm test
npm run typecheck
```

## License

MIT
