# DJ Vault

**Curate DJ sets like a senior engineer ships systems** — vote, search, queue, and play YouTube tracks in a dark, keyboard-first music vault.

Live: **[jasonreis.dev](https://jasonreis.dev)** · App: **[jasonreis.dev/djvault](https://jasonreis.dev/djvault)**  
Portfolio + DJ Vault by [Jason Reis](https://jasonreis.dev).

![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-4-38bdf8?logo=tailwindcss&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5-443e38)

## Features

| Area | What you get |
|------|----------------|
| **Library** | 21 seed tracks (Metallica, Nirvana, Elvis, Ghost, RATM, Tool, …) |
| **Add tracks** | Title, artist, YouTube URL/ID, genre, year (era auto-fills) |
| **Voting** | Reddit-style up/down scores for set ranking |
| **Discovery** | Search + genre chips + **similar tracks** (genre/era/notes) |
| **Similar** | In-vault rank + **YouTube discovery** (Data API via CF Function); one-click add |
| **Best right now** | Apple Music + Deezer rock/metal/alternative charts. 30s preview, or Play to add the YouTube video. Optional X posts that already link a video |
| **Playback** | YouTube embed + reorderable queue + continuous multi-track playlist |
| **Set Mode** | Fullscreen live-set view — big now-playing, up-next, score badges (`f`) |
| **Playlists** | Named sets saved from the queue; play / share / update / rename |
| **Export** | Full library / playlist JSON, or copy a shareable URL |
| **Share** | Open a link → set plays immediately (guest session); optional import / save as playlist |
| **Import** | JSON merge/replace; short links via CF KV when configured |
| **Persistence** | Track list, scores, playlists, queue → `localStorage` (`dj-vault-v1`). Saved list wins; seed catalog is only for first visit or Reset seed. |
| **UX** | Dark/light toggle, mobile card layout, keyboard-first nav |

## Quick start

```bash
git clone <your-repo-url> dj-vault
cd dj-vault
npm install
npm run dev
```

Open the URL Vite prints. With the production base path, local dev is usually:

`http://localhost:5173/djvault/`

```bash
npm run build    # production → dist/ (assets under /djvault/)
npm run preview  # serve dist locally at /djvault/
npm run lint     # oxlint
```

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `/` | Focus search |
| `j` / `k` or `↓` / `↑` | Move selection |
| `Enter` | Play selected |
| `u` / `d` | Upvote / downvote |
| `q` | Add selected to queue |
| `s` | Find similar tracks (selected or now playing) |
| `n` / `p` | Next / previous |
| `f` | Toggle **Set Mode** (fullscreen live set) |
| `a` | Open add-track form |
| `?` | Shortcut help |
| `Esc` | Exit set mode / close similar panel / blur inputs |

## Architecture

```
src/
  components/   # Header, FilterBar, TrackTable, Player, PlaylistPanel, Toolbar, …
  data/         # Seed track catalog
  hooks/        # Keyboard navigation
  lib/          # YouTube helpers, filter/sort, share-link, share API, similarity
  store/        # Zustand + persist (localStorage)
  types.ts      # Shared domain types
functions/      # Cloudflare Pages Functions (YouTube similar, short shares)
```

- **State:** one Zustand store with `persist` (`dj-vault-v1`)
- **Base path:** Vite `base: '/djvault/'` for `https://jasonreis.dev/djvault`
- **Media:** YouTube iframe for playback; optional **YouTube Data API** key (server-side only) for Similar → “New on YouTube” and search-to-add
- **API:** Cloudflare Pages Functions `GET /api/youtube/similar` (discovery) and `GET /api/youtube/search` (add-track search) proxy the Data API; both share secret `YOUTUBE_API_KEY` and the same quota circuit breaker. `GET /api/charts` merges Apple Music and Deezer genre charts (no key). Optional `X_BEARER_TOKEN` mixes in recent rock/metal posts that link a YouTube video.
- **Sharing:** compact Base64URL payload in the URL hash (`#share=…`), or short ids (`#s=…`) stored in Cloudflare KV (`SHARES` binding)
- **Guest sets:** shared links load into ephemeral `guestTracks` and start playback without mutating the library until the user imports

### Data model

```ts
interface Track {
  id: string
  title: string
  artist: string
  youtubeId: string
  genre: Genre
  era: Era
  year: number
  score: number
  notes: string
  addedAt: string  // ISO
}
```

## Deploy — Cloudflare Pages (recommended)

The production build is assembled for **Cloudflare Pages**:

```
dist/
  index.html          → portfolio landing (landing/)
  styles.css
  favicon.svg
  _redirects          → SPA fallback for /djvault/*
  djvault/
    index.html
    assets/
    …
```

Edit the home page in `landing/`. Rebuild ships it to `/`.
### 1. Push the repo to GitHub

```bash
# if you haven’t yet
git remote add origin git@github.com:<you>/dj-vault.git
git push -u origin main
```

### 2. Create a Pages project

1. [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
2. Select the `dj-vault` repo
3. Build settings:

| Setting | Value |
|---------|--------|
| Framework preset | Vite (or None) |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | `/` (repo root) |
| Node version | `22` (or `20`) — set under **Environment variables** → `NODE_VERSION=22` if needed |

4. **Save and Deploy**

You’ll get a URL like `https://dj-vault-xxxx.pages.dev` — open **`…pages.dev/djvault/`**.

### 2b. YouTube discovery (Similar → New on YouTube, and search-to-add)

1. Create a [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) key (Google Cloud → enable YouTube Data API v3 → Credentials → API key). Restrict the key by HTTP referrer or IP if you can.
2. Cloudflare Pages project → **Settings** → **Environment variables** → add **`YOUTUBE_API_KEY`** for **Production** and **Preview**, mark as **Encrypt** / secret.
3. Redeploy so Functions pick up the secret.

Locally:

```bash
# .env.local (gitignored by Vite convention — do not commit)
echo 'YOUTUBE_API_KEY=your_key_here' >> .env.local
npm run dev
```

Without a key, Similar still ranks the vault and shows YouTube search links, and Add track falls back to pasting a link; both surfaces show a clear “not configured” message instead of erroring.

### 2c. Live seed catalog (`SEED_ADMIN_SECRET`)

The starter track list for **new visitors** (and **Reset seed**) is the published catalog in KV (`SHARES` key `seed:catalog`). Bundled `SEED_TRACKS` is the fallback when nothing is published.

1. Pages project → **Settings** → **Environment variables** → add **`SEED_ADMIN_SECRET`** for **Production** (and Preview if you want). Mark as **Encrypt**.
2. Confirm the **`SHARES`** KV binding (see `wrangler.toml`). Publish writes fail without it.
3. Redeploy so Functions pick up the secret.
4. Open `/djvault/` — **Save as seed** appears when the secret is configured.
5. Edit the vault, click **Save as seed**, enter that secret. New browsers get the new list. This browser keeps its localStorage library until you click **Reset seed**.

The password in the dialog must match `SEED_ADMIN_SECRET`. It is never stored in the page.

**Quota / “don’t go broke” guards** (shared by `/api/youtube/similar` and `/api/youtube/search` — one budget, one breaker):

| Guard | What it does |
| --- | --- |
| Response cache | Successful searches cached ~30 min at the edge (same query → no extra units) |
| Auto circuit breaker | On `quotaExceeded` / daily limit, server **stops calling Google** until midnight Pacific; client also skips further requests for the session, for both discovery and add-track search |
| Kill switch | Set **`YOUTUBE_DISCOVERY_ENABLED=false`** (CF env or `.env.local`) to hard-disable all Data API calls without removing the key |

Each Similar open or add-track search costs one `Search.list` (~100 units). Free tier is **10,000 units/day ≈ 100 calls/day combined**. Prefer the kill switch if you want discovery/search off permanently; the breaker handles “ran out today.”

### 2d. Best right now (`/api/charts`)

The library rail calls Apple Music RSS and Deezer’s genre charts (rock, metal, alternative). No key. **Preview** plays the store’s 30-second clip. **Play** adds the song and starts the YouTube embed. A song already in the vault just plays.

Optional: set **`X_BEARER_TOKEN`** (X API v2 app bearer) on Pages and in `.env.local`. Recent rock/metal/grunge/punk posts that link a YouTube video are mixed into the same list. Without the token, charts still load.

Full tracks are not downloaded or rehosted. Playback is the preview URL or the YouTube embed.

### 3. Attach jasonreis.dev

1. Add the domain in Cloudflare (if it isn’t already): **Websites** → **Add a site** → `jasonreis.dev`  
   Point Namecheap nameservers to the ones Cloudflare shows.
2. Pages project → **Custom domains** → **Set up a custom domain** → `jasonreis.dev` (and optionally `www`)
3. After DNS is active:
   - **https://jasonreis.dev/** → redirects into the app  
   - **https://jasonreis.dev/djvault/** → DJ Vault  

When you later ship a full portfolio at `/`, remove the root redirect in `scripts/cf-pages.mjs` (and root `dist/index.html`) and serve the portfolio from another Pages project or the same repo.

### 4. Local check of the Pages layout

```bash
npm run build
npx serve dist   # open http://localhost:3000/djvault/
```

### SPA note

`dist/_redirects` includes:

```
/djvault/*  /djvault/index.html  200
```

Cloudflare still serves real files under `/djvault/assets/` first; the rule only covers client routes.

## Case study (portfolio)

- **Problem:** Rank tracks for DJ sets without a spreadsheet or SaaS lock-in.
- **Approach:** Local-first SPA; YouTube for media; pure filter/sort for snappy UX.
- **Trade-offs:** Single-user by design; embeds depend on YouTube availability; huge libraries may need JSON export instead of share URLs (or short KV links).
- **Senior touches:** Typed domain model, keyboard-first UX, Set Mode for live demos/gigs, named playlists, play-on-open share links, accessible focus rings, mobile cards + desktop table, subdirectory-ready deploy.

### Short share links (optional)

Without extra setup, **Share playlist** embeds the set in the URL (`#share=…`). For shorter permanent links:

1. Cloudflare Dashboard → **Workers & Pages** → **KV** → create a namespace (e.g. `dj-vault-shares`)
2. Pages project → **Settings** → **Functions** → **KV namespace bindings**
   - Variable name: **`SHARES`**
   - Bind to that namespace for **Production** and **Preview**
3. Redeploy

Then share buttons prefer `POST /api/share` → `#s=<id>` URLs. If KV is missing, the client falls back to hash payloads automatically.

## Roadmap

- [ ] Multi-device sync (Supabase / DynamoDB)
- [ ] Spotify / Apple Music export
- [ ] Local LLM “suggest similar tracks” (Ollama)
- [ ] Collaborative vaults

## License

MIT — use it, fork it, spin your own vault.

---

Built by **Jason Reis** · [jasonreis.dev](https://jasonreis.dev)
