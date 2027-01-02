# Third-party components & AI usage

## Open-source libraries

| Component | License | Purpose |
|---|---|---|
| FastAPI | MIT | HTTP API |
| Pydantic / pydantic-settings | MIT | Validation, config from ENV |
| uvicorn | BSD-3 | ASGI server |
| prometheus-client | Apache-2.0 | Metrics |
| sentry-sdk | MIT | Error reports from the API, off unless an admin turns them on |
| httpx | BSD-3-Clause | HTTP client for Jira Data Center |
| cryptography | Apache-2.0 / BSD-3-Clause | Fernet encryption of the Jira token |
| PyJWT | MIT | Checks the signed answers of Google and Apple, and signs the one Apple asks for |
| pycrdt | MIT | Shared document (CRDT) of a live board on the server; bundles Yrs (MIT) |
| icalendar | BSD-2-Clause | Reads the tasks of a CalDAV server; brings python-dateutil (BSD-3-Clause) and tzdata (Apache-2.0) |
| psycopg 3 (`psycopg[binary]`) | LGPL-3.0 | Postgres driver; the wheel bundles libpq (PostgreSQL License) |
| psycopg_pool | LGPL-3.0 | Postgres connection pool |
| rlottie-python | LGPL-2.1 | Draws the built-in stickers from Lottie to animated WebP; the wheel bundles [rlottie](https://github.com/Samsung/rlottie) (MIT) |
| Pillow | MIT-CMU (HPND) | Reads pictures put on boards, removes their metadata and makes their smaller WebP copies; the wheel bundles libwebp, libjpeg-turbo, libpng and zlib (BSD-style licenses) |
| MCP Python SDK (`mcp`) | MIT | The MCP server for a person's own AI agent; brings httpx2, sse-starlette, jsonschema, pyjwt and others, all MIT, BSD or Apache-2.0 |
| PostgreSQL (`postgres:18` Docker image) | PostgreSQL License | The database in the compose files, unchanged |
| React | MIT | UI |
| driver.js | MIT | Product tour, loaded only when the tour runs |
| @sentry/browser | MIT | Error reports from the page, loaded only when they are on |
| Vite | MIT | Build |
| Tailwind CSS | MIT | Styles |
| shadcn/ui, cn | MIT | Components, theme, class merging |
| Radix UI | MIT | Accessible primitives for shadcn |
| lucide-react | ISC | Icons |
| PixiJS | MIT | Draws the board's elements at rest with WebGL2, loaded with a board only when that is on |
| lexical, @lexical/history, @lexical/link, @lexical/list, @lexical/rich-text, @lexical/utils | MIT | Editor for formatted text on the board |
| Octicons `mark-github` (inlined SVG path) | MIT | GitHub icon in the About panel |
| Jira icon (`frontend/src/sources/marks/jira.svg`, from `@atlaskit/logo` 23.3.1) | Apache-2.0 for the file; the mark is a trademark of Atlassian, used unchanged under its [trademark guidelines](https://www.atlassian.com/legal/trademark) | Marks tasks that come from Jira |
| simple-icons 16 (devDependency of `site/`) | CC0-1.0 for the files; each mark is a trademark of its owner, shown unchanged in its brand color to name trackers on the landing page | Logos of trackers other than Jira and GitHub on tiko.run |
| GitHub mark (`frontend/src/sources/marks/github.svg` and `github-dark.svg`, the `mark-github` icon of GitHub's Octicons) | MIT for the files; the mark is a trademark of GitHub, used unchanged in black and in white under its [logo policy](https://docs.github.com/en/site-policy/other-site-policies/github-logo-policy) | Marks tasks that come from GitHub |
| Google "G" (`frontend/src/auth/marks/google.png`, the `g-logo.png` of Google's sign-in branding guidelines) | A trademark of Google, used unchanged and in its own colors under its [branding guidelines](https://developers.google.com/identity/branding-guidelines) | The button to sign in with Google |
| Apple logo (`frontend/src/auth/marks/apple.svg` and `apple-dark.svg`, from simple-icons 16) | CC0-1.0 for the files; a trademark of Apple, shown in black and in white | The button to sign in with Apple |
| Linear logo (`frontend/src/sources/marks/linear.svg` and `linear-dark.svg`, the `logo-dark` and `logo-light` files of Linear's brand assets) | A trademark of Linear, used unchanged with Linear's written consent, under its [brand guidelines](https://linear.app/brand) | Marks tasks that come from Linear |
| Todoist logomark (`frontend/src/sources/marks/todoist.svg` and `todoist-dark.svg`, the `Color` and `White` icons of Todoist's brand assets) | A trademark of Doist, used unchanged under its [brand guidelines](https://www.todoist.com/brand-assets/todoist-logo.zip); tiko is not created by, affiliated with, or supported by Todoist | Marks tasks that come from Todoist |
| React Flow (@xyflow/react) | MIT | Infinite canvas, nodes and edges |
| Yjs, y-websocket, y-protocols, lib0 | MIT | Shared document (CRDT) of a live board in the browser and its WebSocket sync |
| IBM Plex Sans (@fontsource-variable/ibm-plex-sans) | OFL-1.1 | UI font; outlined in the logo and covers in `brand/` |
| JetBrains Mono (@fontsource-variable/jetbrains-mono) | OFL-1.1 | Monospace font for task keys |
| fake-indexeddb | Apache-2.0 | IndexedDB in frontend tests (dev only) |
| Playwright (@playwright/test) | Apache-2.0 | Browsers that compare the two ways of drawing the board, in `scripts/pictures` (dev only) |
| typing-extensions | PSF-2.0 | Protocol checks in backend tests on Python 3.12 (dev only) |
| class-variance-authority | Apache-2.0 | Component variants |
| TanStack Query | MIT | Server state |
| zod | MIT | API response validation |
| react-hotkeys-hook | MIT | Keyboard shortcuts |
| sonner | MIT | Toasts |
| Shiki | MIT | Code colors, loaded only when a board shows code; grammars and GitHub themes from its bundles (MIT) |
| marked | MIT | Markdown → HTML for legal pages at build time |
| pip-licenses | MIT | Python dependency license check (`make licenses`) |
| license-checker-rseidelsohn | BSD-3-Clause | npm dependency license check (`make licenses`) |
| Radicale (`tomsquest/docker-radicale` image), Nextcloud (`nextcloud` image), Caddy (`caddy` image) | GPL-3.0 / AGPL-3.0 / Apache-2.0 | CalDAV servers in `scripts/caldav-stand/` for tests and checks by hand, run unchanged as separate programs, not shipped |
| fontTools, brotli, uharfbuzz, resvg-py | MIT / MIT / Apache-2.0 / MIT | Outline text and render PNG in `brand/generate.py` (run by hand with `uv run --with`, not shipped) |

Full list with versions: lock files (`backend/uv.lock`, `frontend/package-lock.json`).

## Models and external APIs

| Model / API | Provider | How it is used |
|---|---|---|
| Jira Data Center REST API v2 | the user's own Jira instance | Reads issue fields with the user's personal access token |
| tiko usage stats collector | Cloudflare Workers and Neon Postgres (EU), run by the tiko project | Receives the install event and the daily ping described in the guide's Usage stats page; off with `TIKO_USAGE_STATS=false` |
| GitHub REST API | github.com | Reads issues and pull requests of public repositories, without a token or with the server's read-only `GITHUB_TOKEN` |
| Linear GraphQL API | api.linear.app | Reads issues with each person's own Linear API key |

## Data

| Dataset | Source | License | Note |
|---|---|---|---|

## Templates

## Stickers

The built-in stickers are [Noto Animated Emoji](https://googlefonts.github.io/noto-emoji-animation/) by Google, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Kept in `backend/app/adapters/stickers/noto/` as Lottie packed with xz, with a catalog of their names and sections; fetched by `scripts/fetch-noto-stickers.py`. tiko draws them to animated WebP at 30 fps and starts each loop on its most recognisable frame; the drawings themselves are not changed. Credited in the user guide where stickers are described.

## Music

Bundled in `frontend/public/music/`, re-encoded to MP3 112 kbps. All CC0 (public domain), no attribution required; credited anyway.

| Track | Author | License | Source |
|---|---|---|---|
| Laundry On The Wire, Keeping Cool, First Snow, 2 Hour Delay | HoliznaCC0 | CC0 | [Lo-Fi and Chill collection](https://opengameart.org/node/161819) |
| Families, Autumn | HoliznaCC0 | CC0 | [Chill Beats Collection](https://opengameart.org/content/chill-beats-collection) |
| Lofi Hip Hop Loop | omfgdude | CC0 | [OpenGameArt](https://opengameart.org/content/lofi-hip-hop-loop) |

- Project skeleton and methodology — [launchpad](https://github.com/Smacktur/launchpad).
- User guide site — [Astro](https://github.com/withastro/astro) and [Starlight](https://github.com/withastro/starlight) (MIT), with the IBM Plex Sans and JetBrains Mono packages above, the Starlight plugins [starlight-sidebar-topics](https://github.com/HiDeoo/starlight-sidebar-topics) (MIT) and [starlight-openapi](https://github.com/HiDeoo/starlight-openapi) (MIT, with [httpsnippet](https://github.com/Kong/httpsnippet), MIT, for code samples), built in CI and served from GitHub Pages, not shipped with the app. Astro pulls in [sharp](https://github.com/lovell/sharp) (Apache-2.0) with prebuilt libvips (LGPL-3.0-or-later) for build-time image processing.
- Landing page (`site/`) — [Astro](https://github.com/withastro/astro) and its sitemap integration (MIT), icons from [lucide-static](https://github.com/lucide-icons/lucide) (ISC) inlined at build time, the same two fonts and the tracker marks above, built in CI and served from Cloudflare Pages, not shipped with the app.

## AI development tools

| Tool | Used for |
|---|---|
| Claude Code | Code generation, debugging, docs |
| OpenAI Codex | Parallel development, cross-review |
| GitHub spec-kit | Spec, plan, tasks (`specs/`) |
| gstack | Scope and architecture review, QA, security |
| context7 MCP | Up-to-date library docs |
| marketingskills (MIT, Corey Haines) | Marketing skills for `/grow`: product context, customer research, copy, creators, referrals, communities, directories; local agent tooling, not shipped in the repository |
| Hallmark (MIT), Impeccable (Apache-2.0) | Design skills: UI generation and critique; local agent tooling, not shipped in the repository |
| Playwright MCP, Chrome DevTools MCP, shadcn MCP | UI checks in the browser, components |
