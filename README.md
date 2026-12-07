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

The settings page shows which brain is answering, and where your words go.

### ChatGPT, Cursor, Antigravity and OmniRoute

Set `TANDEM_BRAIN` in `.env` to pick another brain, put the key it needs in the
same file, and restart. Keys are read from `.env` or the environment only;
nothing in the app asks for or displays one.

| `TANDEM_BRAIN` | Answers come from | What it needs |
| --- | --- | --- |
| `chatgpt` | OpenAI's API, with ChatGPT's models (`gpt-6.2-sol` by default) | `OPENAI_API_KEY`, an API key from platform.openai.com. A ChatGPT subscription does not include API access; to use a subscription, connect it in OmniRoute and set `OMNIROUTE_API_KEY` instead |
| `cursor` | Cursor, through an OmniRoute gateway (`cu/auto` by default) | `OMNIROUTE_API_KEY`, and Cursor connected in OmniRoute |
| `antigravity` | Antigravity, through an OmniRoute gateway (`antigravity/gemini-3.8-flash-low` by default) | `OMNIROUTE_API_KEY`, and Antigravity connected in OmniRoute |
| `omniroute` | Whatever your OmniRoute gateway routes to (model `auto` by default) | `OMNIROUTE_API_KEY` |

Cursor and Antigravity have no public chat API of their own, which is why they
go through [OmniRoute](https://omniroute.online), a gateway you run yourself
that speaks the OpenAI protocol. Its key is on the OmniRoute dashboard under
Endpoints, and Tandem expects it at `http://localhost:20128/v1` unless
`OMNIROUTE_BASE_URL` says otherwise.

- `TANDEM_MODEL` picks the model. On the Cursor, Antigravity and
  ChatGPT-through-OmniRoute routes a bare name gets the gateway's prefix
  (`composer-2.5` becomes `cu/composer-2.5`); with `omniroute` the name is sent
  as written, so `cc/claude-opus-5-5` or a combo name both work.
- A brain picked by name never falls back to the demo. If its key is missing
  the server refuses to start and says which setting to add; if a reply fails
  later, the call says so and the settings page explains why.
- Camera frames go to OpenAI's own API, and to no other route unless you set
  `TANDEM_VISION=on`, because a gateway may hand the turn to a model that
  cannot take images.
- Tandem asks OpenAI's API for low reasoning effort to keep replies quick. A
  model that does not take that setting rejects the request; set
  `TANDEM_REASONING_EFFORT=off` for those.
- `OPENAI_BASE_URL` points the `chatgpt` brain at any other service that speaks
  the OpenAI chat protocol. Whatever is in `OPENAI_API_KEY` is sent to that
  service, so give it that service's key, not your OpenAI one.
- The key and every conversation travel to the address you set. Keep a gateway
  on this machine or give it an `https` address: Tandem refuses a plain `http`
  address on another machine unless `TANDEM_ALLOW_PLAIN_HTTP=on` says the
  network between them is trusted.
- The settings page says which kind of service gets your words but not its
  address, since anyone who can open Tandem can read that page. The address,
  model and route are written to the server log at startup.

## Settings

All optional; set them in `.env` or the environment.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `5180` | Port for the one web + API server |
| `TANDEM_HOST` | `127.0.0.1` | Interface to listen on. Anything but loopback needs the production build |
| `TANDEM_BRAIN` | `auto` | `auto` (Claude when credentials exist, else the demo brain), `claude`, `chatgpt`, `cursor`, `antigravity`, `omniroute` (that brain only: a reply fails rather than falling back), or `scripted` |
| `TANDEM_MODEL` | the brain's own | Model for replies: `claude-opus-5-5` for Claude, and the defaults in the table above for the others. Smaller models answer faster |
| `OPENAI_API_KEY` | none | Key for `TANDEM_BRAIN=chatgpt` |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Another OpenAI-compatible service for the `chatgpt` brain |
| `OMNIROUTE_API_KEY` | none | Key for the `cursor`, `antigravity` and `omniroute` brains, and for `chatgpt` when no OpenAI key is set |
| `OMNIROUTE_BASE_URL` | `http://localhost:20128/v1` | Where the OmniRoute gateway listens |
| `TANDEM_ALLOW_PLAIN_HTTP` | `off` | `on` lets `OPENAI_BASE_URL` or `OMNIROUTE_BASE_URL` be a plain `http` address on another machine |
| `TANDEM_VISION` | the brain's own | `on` or `off`: whether camera frames go to the model. On for Claude and OpenAI's API, off for the other routes |
| `TANDEM_REASONING_EFFORT` | the brain's own | For the OpenAI-style brains: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, or `off` to send no setting. `low` for OpenAI's API, not sent to the other routes |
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
- **Sight.** With the camera on and a brain that can see, one still frame goes
  with each thing you say. Frames are not stored, and the server drops them for
  a brain that is not set up to see.
- **Ownership.** There are no accounts. A cookie marks conversations as yours;
  anything you may not see answers `403 not_shared`, whether it is private,
  deleted, or never existed. Sharing makes a transcript readable by link.

```
src/shared   types, personas, sentence splitting, visemes, echo detection
src/server   config, SQLite repository, API routes, turn streaming, brains
src/client   call engine and browser adapters, pages, components, styles
```

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — the decisions that are in the code.
- [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) — assets, trust boundaries, STRIDE, residual risk.
- [docs/DEMOS.md](docs/DEMOS.md) — one demo script per milestone.
- [docs/research/](docs/research/00-index.md) — what to reuse, what to avoid, and the license position for each source studied.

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
- In the production build the settings page says only that replies are
  failing, not why. The reason (a rejected key, an empty account, an
  unreachable gateway) is in the server log.
- There is no moderation layer and no accounts. Treat a shared link as public.
