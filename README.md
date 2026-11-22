# Aria · Voice Support Assistant

A humanized, voice-first customer support assistant with a **user side** (the website customers talk to) and an **admin side** (the dashboard support teams run it from). It runs entirely on its own built-in support engine: no API keys, no outside AI service, no per-message cost.

**Live demo:** https://aravindrishwith.github.io/AI-Customer-Support-Chat-System-VoiceBot-/ (admin: [/admin/](https://aravindrishwith.github.io/AI-Customer-Support-Chat-System-VoiceBot-/admin/), password `lumen-admin`)

Light "green & gold" theme: warm white and cream surfaces, British racing green, deep gold accents.

## Run it

```bash
npm start
```

No `npm install` is needed: the project has no dependencies, just Node 18 or newer.

- **User side:** http://localhost:5180
- **Admin side:** http://localhost:5180/admin/ (default password `lumen-admin`)

### Admin password

- **Change it:** Admin → Assistant settings → **Password** (needs the current password; signs out other devices).
- **Forgot it:** click **Forgot password?** on the sign-in page, then **Get a reset code**. A one-time code (valid 10 minutes, 5 tries) prints in the terminal where `npm start` is running, so only the person running Aria can reset it.
- Passwords set in the dashboard are stored as salted scrypt hashes in `data/db.json`. Before one is set, `ADMIN_PASSWORD` in `.env` is used, or the default `lumen-admin`.

Voice input works in Chrome, Edge and Safari. Allow the microphone when asked. Customers can always type instead.

## User side

- **Talk naturally:** tap the orb or press <kbd>Space</kbd>. Live captions show what you say, and Aria notices when you've finished your thought.
- **It talks back:** replies are spoken sentence by sentence, in the browser's most natural voice.
- **Interrupt anytime:** tap the orb, press <kbd>Space</kbd>, or (with headphones) just talk over Aria.
- **Mood-aware:** each reply has a tone (warm, upbeat, calm, caring, focused, apologetic) that changes the voice's speed and pitch and the orb's colours.
- **Human touches:** short fillers while it works ("One sec, let me find that order"), greets you by time of day, remembers your name and which order you meant.
- **Real actions with live cards:** order tracking, refund check, account overview, help-center answers, support tickets, callbacks.
- **Hands-free mode**, voice and speed settings, and a one-tap feedback prompt.

## Admin side

| Page | What it does |
| --- | --- |
| Overview | Conversations, resolved by Aria, satisfaction, open tickets, avg turns, callbacks; conversations per day; customer mood; actions taken; recent conversations |
| Conversations | Search and filter every conversation; full transcript with moods and actions; status, internal notes, delete |
| Tickets & callbacks | Work the tickets Aria opens: status, priority, team notes; mark callbacks done or missed |
| Knowledge base | Add, edit and delete the help answers Aria gives; test which answer a question finds |
| Orders | Edit status, delivery estimate, latest scan and carrier; Aria says the new version on its next reply |
| Assistant settings | Name, company, greeting, "didn't understand" reply, default voice speed, online/offline switch and offline message |

Sample conversations and tickets are seeded so the dashboard isn't empty; remove them with **Remove sample data** on the overview.

## How it's built

| Piece | File |
| --- | --- |
| HTTP server, routing, reply streaming, conversation logging | `server.js` |
| Conversation engine (understanding + replies) | `server/brains.js` |
| Support tools (orders, refunds, help center, tickets, callbacks) | `server/tools.js` |
| JSON-file database and seed data (`data/db.json`) | `server/db.js` |
| Admin sign-in (HttpOnly cookie), password change and reset, admin API | `server/admin.js` |
| User site: page, styles, voice engine, orb, chat client | `public/index.html`, `public/css/styles.css`, `public/js/*` |
| Admin dashboard | `public/admin/*` |

To reset all data, stop the server and delete `data/db.json`; it's re-seeded on the next start. To connect real systems, replace the functions in `server/tools.js` with calls to your own order, billing and ticketing APIs.

## GitHub Pages (online demo)

GitHub Pages can't run the Node server, so the online demo is a browser-only build: the same engine, tools and admin logic run in the visitor's browser and save to that browser's storage. Each visitor gets their own copy of the demo data; **Reset demo data** in the admin restores it. On the demo, the password-reset code is shown on screen because there's no server terminal.

To rebuild and redeploy:

```bash
npm run build:pages
```

That writes `dist-pages/`, which is published to the `gh-pages` branch. Browser-only files live in `pages/` (`db.js` for localStorage, `local-api.js` answering the site's `/api` calls).
