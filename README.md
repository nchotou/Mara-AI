# Tandem

A video call with an AI persona, in the browser. You talk, they listen and
answer out loud with a moving face; you can cut in mid-sentence, read live
captions, type instead of talking, and keep or share the transcript afterwards.

Tandem is an original implementation. Its feature set was informed by studying
the public pages of an existing conversational-avatar product
(see [docs/SPEC.md](docs/SPEC.md) for what was observed and what was inferred);
no code, copy, artwork, or branding was taken from it.

## Run it

Requires Node 24.3 or newer.

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5180 in **Chrome or Edge**. Voice input uses the
browser's speech recognition, which Firefox and some other browsers lack; there
you can still type, and replies are still spoken where the browser has a voice.

For a production build:

```powershell
npm run build
```

```powershell
npm start
```

## Giving it a real brain

Without credentials Tandem runs a scripted demo brain that only reflects what
you say. To talk to Claude, give the server credentials and restart it:

```powershell
ant auth login
```

or put `ANTHROPIC_API_KEY=...` in a `.env` file (copy `.env.example`). If
Claude Code warns that its own `/login` is expiring, run `/login` there first.

The settings page shows which brain is answering.

## Settings

All optional; set them in `.env` or the environment.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `5180` | Port for the one web + API server |
| `TANDEM_HOST` | `127.0.0.1` | Interface to listen on. Anything but loopback needs the production build |
| `TANDEM_BRAIN` | `auto` | `auto` (Claude when credentials exist, else the demo brain), `claude` (Claude only: a reply fails rather than falling back), or `scripted` |
| `TANDEM_MODEL` | `claude-opus-5-5` | Claude model for replies; smaller models answer faster |
| `TANDEM_DB` | `data/tandem.db` | SQLite file, created on first run |
| `TANDEM_SESSION_MINUTES` | `10` | Length of a call before it ends (the caller can extend) |
| `TANDEM_TURNS_PER_HOUR` | `600` | Replies per hour across all callers together, a ceiling on model spend |

## How it works

- **One process, one port.** A Node HTTP server sends `/api/*` to a Hono app
  and everything else to Vite (development) or the built files (production).
- **Turns.** The browser turns speech into text, posts it, and reads the reply
  as a server-sent event stream. Each sentence is spoken as soon as it is
  complete, with the mouth driven by a viseme timeline.
- **Cutting in.** Speaking over the persona (or pressing Esc) stops the reply.
  The transcript is trimmed to the words that were actually heard and marked
  "cut off", and the model is told so on the next turn.
- **Sight.** With the camera on and Claude connected, one still frame goes with
  each thing you say. Frames are not stored.
- **Ownership.** There are no accounts. A cookie marks conversations as yours;
  anything you may not see answers `403 not_shared`, whether it is private,
  deleted, or never existed. Sharing makes a transcript readable by link.

```
src/shared   types, personas, sentence splitting, visemes, echo detection
src/server   config, SQLite repository, API routes, turn streaming, brains
src/client   call engine and browser adapters, pages, components, styles
```

## Checks

```powershell
npm run typecheck
```

```powershell
npm run coverage
```

## Putting it on a network

Tandem listens on loopback by default. If you expose it:

- Use the production build (`npm run build`, then `npm start`). The
  development server hands out source files, so it refuses to listen anywhere
  but loopback.
- Serve it over HTTPS. Browsers only allow the microphone and camera on
  `localhost` or HTTPS.
- Have the reverse proxy pass the original `Host` header through; the
  same-origin check on writes compares it with the request's `Origin`. Have
  it send `X-Forwarded-Proto: https` too: that header is how Tandem knows to
  mark the owner cookie `Secure`.
- Rate limits key on the socket address, so behind a proxy every visitor
  shares one budget. Replace them with limits at the proxy for real traffic.
- `TANDEM_TURNS_PER_HOUR` caps replies for everyone together. It protects the
  model bill, not fairness: one heavy caller can use the whole hour's budget.
- The length of a session is enforced in the browser, not by the server.
- There is no moderation layer and no accounts. Treat a shared link as public.
