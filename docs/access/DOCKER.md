# Docker: run the planner on a Linux Docker host

> Audience: future Claude sessions and the owner. Status: TRACKED in a PUBLIC repo (no host names, addresses or tailnet names here, ever; they live in the private runbook). Last verified: 2026-12-01 ~02:00 Phoenix (that pass: tags, network, file modes, the CSP argument; the rest at ~00:48; "Importing from the coach": its curl lines at 04:17 against VGC Meta's coach server code with a made-up token, not a container), on this PC's Docker Desktop only, with made-up data (the table under "What was tested"). NOT checked: a Linux Docker host, an HTTPS proxy in front, a real phone, the VGC Meta stack itself, the coach in its container, `create_host_path: false` (Docker Desktop creates the missing folder anyway; Linux should refuse to start).

## What runs

One container, `planner`: nginx 1.30 (non-root, uid 101) serving the built app. No Node, no database and no secret at run time.

| Need | How the container has it |
|---|---|
| The app (`dist/`, with the 1,025 profile pictures) | In the image |
| Pokémon and item icons (`public/sprites`, git-ignored artwork) | NOT in the image: mounted read-only from `${VGC_DATA}/planner/sprites` |
| VGC Meta's team feed (Top teams) | nginx hands `/vgc-meta/feed.json`, `/vgc-meta/feed-*.json` and `/vgc-meta/pastes/*.txt` to `vgc-meta-feed:4400` on the shared `vgc` network, GET only. Built in as the start feed (`VITE_TEAM_FEED_URL=/vgc-meta/feed.json` in compose.yaml), so it follows whatever address the page was opened on |
| VGC Meta's teams page (since 2026-12-17) | nginx hands `/vgc-meta/teams/` (= `index.html`), `teams.json` and `sprites.json` to `vgc-meta-feed:4400/teams/`, GET only, unbuffered (teams.json is ~8 MB, `/tmp` a 16 MB tmpfs); `/vgc-meta/teams` redirects there. Its OWN headers, not `security-headers.inc`: the page has one inline script and one inline style and shows sprites as `blob:` URLs, so its policy allows exactly that and nothing else (`connect-src 'self'`, `img-src blob: data:`). The page and its nightly rebuild: vgc-meta `docs/info/TEAMS-PAGE.md` |
| VGC Meta's coach (4410) | Not needed to run, and the planner never calls it by itself. **Importing by address does**: the Import dialog's "…or fetch from a URL" and `?import=<url>` links make the BROWSER fetch whatever address they are given, such as the coach's `/api/planner/pack`. This image blocks that one, and the coach on the server wants a token that a page cannot send: "Importing from the coach" below has the way that works |
| VGC Meta's capture (4420) | Not needed: nothing in `src/` calls it |
| Accounts API (`server/`, Cloudflare Worker + D1) | Not included. `/api/*` answers 404 JSON and the app hides sign-in, exactly as it runs on the PC today |
| pokepast.es, vrpastes, Showdown replays | The BROWSER fetches them; the container needs no internet |

`npm run dev` on a PC is unchanged: without `VITE_TEAM_FEED_URL` it still starts with `http://localhost:4400/feed.json`, and a plain production build with no feed.

## ⚠️ USER DATA: teams and gameplans are NOT on the server

**They live in each browser's `localStorage`, per address (scheme + host + port), and nowhere else.** Moving the app to another host moves none of it:

- The new address starts EMPTY on every device, and desktop, laptop and phone each hold their OWN library. Nothing syncs.
- The existing library belongs to the address it was made on, `http://localhost:5173` (`http://127.0.0.1:5173` is a different one). It can only be exported while a planner answers there. **Export before the PC's server is retired.** The data itself stays in that browser profile until site data is cleared, so a late export only needs `npm run dev` again.
- Backing up the server backs up no teams.

### Carry it over (once per device)

1. Old address `http://localhost:5173` (start the dev server if it is down), in the browser profile that has the teams. Close every other planner tab and reload this one (KI-4). Note how many teams and gameplans it shows.
2. Sidebar **Export all** → **Download .json** (`vgc-gameplans-all.json`). Keep two copies, one off this PC.
3. **Look at the file's size.** The importer refuses a chosen file, and a fetched one, over **2,000,000 bytes**; the exporter has no cap. Over it: export team by team (a team page's **Export team**), or paste the JSON into the Import box, which has no size check in the code (the paste route was not tried).
4. Get the file to the other device. New address: **Import** → tab **Backup file (JSON)** → choose the file → **Import**. Into an EMPTY planner only, and once. (Tested 2026-12-01 with one made-up team between two separate browser profiles, the second emulating a phone. Never drilled with the real library.)
5. Compare the team and gameplan counts with step 1, and open a few. Only then rely on it. Never clear the old browser's data before this.
6. By hand on each device: the official team list's **player details** (never exported, by design), theme, zoom.

| Limit | What happens |
|---|---|
| A team with that name is already there (any case) | It keeps its OLD paste; the file's gameplans are added to it AGAIN. Import is a merge by name, not a sync (`mergeImport`, `src/domain/codec.ts`), so it cannot keep two devices level |
| More than 200 teams, or 500 gameplans in a team | The file is refused (`LIMITS`, same file) |
| Not in the file | player details, theme, zoom, chosen feed address, last import address, "What's new" and tour state, unreadable-library backups |
| Same-named teams inside one file | They become one team: the first one's paste, everybody's gameplans |

### One library on every device: costed, NOT built (the owner's decision)

The app already has the feature: signed in, every edit goes to `/api` about 1.5 s later, with a version per record, so a stale device gets a 409 ("reload") instead of overwriting (README "Accounts"). The first sign-in on a device offers to add its local gameplans. Only the place to run `server/` is missing. It is not configuration away: `wrangler.toml` is upstream's production, and there is no self-hosted server mode in the repo. Both ways of adding one were tried on 2026-12-01 in a scratch folder with the local test sign-in and made-up data:

| Option | Tried | Memory seen | Work | For / against |
|---|---|---|---|---|
| A. This branch as it is | — | — | none | One device is "the" planner, the rest are copies. Reading on a phone works; editing in two places does not |
| B. The Worker unchanged on local workerd (Miniflare) | Runs: sign-in, save, 409 and read all right. Its data did NOT survive a restart with the setting tried (the installed Miniflare is a 5.0 alpha with new options), not pursued | 69 MB workerd + 168 MB Node (Windows) | about half a day, plus the restart problem | A development emulator as a server; 92 MB binary, glibc image; breaks on tool upgrades |
| **C. Small Node server: `handleApi` + `store-d1.ts`, both unchanged, over `node:sqlite`** | Works, **and kept its data over a restart**: a 20-line stand-in for D1, all seven migrations, Node 22.23.5 in a container (read-only, non-root, no capabilities, no network) | 27 MB (container) | about 150 lines plus tests, a compose service with a data volume, one nginx line, a nightly `VACUUM INTO` copy: about a day, one 150–250k-token agent session (both guesses) | One SQLite file to back up; no new dependency. `node:sqlite` is still marked experimental in Node 22 |
| D. An account on upstream's site | no | — | none | The owner's teams on somebody else's server |
| E. A new JSON store of our own | no | — | more than C | New sync and conflict code for what `server/` already does |

**Recommendation: C**, as its own PR, after A runs on the host. Before it: the sign-in. Discord or Google needs an OAuth app whose redirect is `<https address>/api/auth/<provider>/callback`, two secrets per provider on the host (`DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, or the `GOOGLE_` pair, as files), `APP_URL` set to the https address, and outbound internet from the API container at sign-in. The local test sign-in refuses anything but localhost, rightly; trusting the private network's identity header instead would be a new way in, so a security decision of the owner's. Whether the providers accept the private https name as a redirect was not checked. Account limits: 200 teams, 1,000 gameplans, 5 MB, 512 KB per request. Player details stay on the device even then.

## Importing from the coach (matchup pack, replays)

Import by address from the coach does not work on this image as built: its `connect-src` lists no coach. With VGC Meta's coach on the server it cannot work at all: that coach wants a token in a header with every request, and a page cannot send it. (pokepast.es, vrpastes and Showdown replays need nothing.) **Fetch the file, then import it**, on the server or over an SSH forward of 4410.

The token goes to curl in a file, never in the command line: a `$(cat …)` there ends up in the process list. The file has one line, `X-VGC-Coach-Token: <the token>`. Make it once, readable by you only and outside any repo, from the bare token (VGC Meta's `docs/access/DOCKER.md` says where that is kept):

```bash
( umask 077; { printf 'X-VGC-Coach-Token: '; cat <token file>; } > coach-header.txt )
curl -f -H "@coach-header.txt" -o my-team-pack.json "http://127.0.0.1:4410/api/planner/pack?team=my-team.txt&top=12"
```

In PowerShell (the quotes around `@…` are needed there):

```powershell
[IO.File]::WriteAllText("$PWD/coach-header.txt", 'X-VGC-Coach-Token: ' + (Get-Content -Raw <token file>).Trim())
curl.exe -f -H "@coach-header.txt" -o my-team-pack.json "http://127.0.0.1:4410/api/planner/pack?team=my-team.txt&top=12"
```

A 403 (curl ends with 22 and writes no file) means a missing or wrong token. A coach started without a token, as `npm run coach` does by default on a PC, needs no `-H`.

Then **Import** → tab **Backup file (JSON)** → choose `my-team-pack.json` → **Import**. Same 2,000,000-byte cap as any backup.

**Only for a coach without a token** (never the one on the server): to have the address work instead, three things are needed (**the whole chain was never tried**; only the first was, with a made-up answer for the coach):

1. Build with one extra origin: `PLANNER_CONNECT_SRC=http://127.0.0.1:4410` in `.env`, then build under a tag this host does not have yet (the commit plus `-coach`, for one). It takes one exact origin: https, or http on localhost / 127.0.0.1; anything else fails the build. Empty, the default, leaves the policy byte for byte as it is (`deploy/connect-src.ts`).
2. `VGC_COACH_ALLOWED_ORIGINS=<this planner's address>` on the coach.
3. A coach the BROWSER can reach: `127.0.0.1` is the device the page is open on, so it works on the PC that runs that coach and not on a phone. The browser may also ask before a site may talk to the local machine.

Do not proxy the coach through this nginx: the token is the coach's only lock against whoever can open its port (its login check goes by headers that such a path would not carry), and an nginx that added the token would hand the coach to everyone who can open the planner.

## First run on a host

Needs Docker with compose v2 (`start_interval` in the health check needs Engine 25+) and BuildKit (the default; `COPY --chmod` needs it), on linux/amd64. `/opt/homelab` belongs to root, mode 0750: use a root shell (`sudo -i`).

```bash
# The stack folder is the checkout: /opt/homelab/vgc-planner/compose.yaml, project name vgc-planner
git clone https://github.com/skymitch9/vgc-planner.git /opt/homelab/vgc-planner && cd /opt/homelab/vgc-planner
docker network create vgc                    # ONCE per host, for this stack and VGC Meta's; "already exists" is fine
cp .env.example .env                         # only PLANNER_TAG must be set (below); the rest have defaults
mkdir -p /srv/vgc/planner                    # ${VGC_DATA}/planner
# Icons: copy an existing checkout's public/sprites to ${VGC_DATA}/planner/sprites (about 50 MB, 3,000 files,
# world-readable), or make them on the host (needs git and node): npm run sprites, then copy public/sprites there.
sha=$(git rev-parse --short=12 HEAD)
PLANNER_TAG=$sha docker compose build && sed -i "s/^PLANNER_TAG=.*/PLANNER_TAG=$sha/" .env
docker compose up -d --wait                  # returns when the health check passes
```

Size: at most 0.5 CPU and 64 MB of the host while running; the BuildKit build took 25 s under a 2 CPU / 2 GB limit (its peak was not measured) and can be done elsewhere and carried over with `docker save` / `docker load`.

It answers on `http://127.0.0.1:5173` of that host only (`PLANNER_PORT` changes it). Other devices reach it through the host's private HTTPS proxy, pointed at that port: inside the private network only, never public. Plain http to another machine also works: a page there is not a secure context, so browsers give it no Clipboard API, and the Copy buttons use the copy command instead (`src/ui/clipboard.ts`; before 2026-12-01 they failed).

**The `vgc` network is made by hand, once: `docker network create vgc`.** Both stacks join it as `external` (VGC Meta's compose.yaml on its Docker branch, read 2026-12-01), so they start and stop in any order and neither `down` removes it. Missing, compose says `network vgc declared as external, but could not be found`: create it.

⚠️ From Git Bash on Windows, a build argument that starts with `/` is rewritten into a Windows path (`/vgc-meta/feed.json` became `C:/Program Files/Git/vgc-meta/feed.json`, 2026-12-01). Use compose, or `MSYS_NO_PATHCONV=1`. The app now ignores such a value instead of showing it.

## Check it

```bash
docker compose ps                            # "healthy"
docker compose exec planner planner-health   # ok, or what is wrong
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5173/vgc-meta/feed.json                          # 200 with VGC Meta up, 502 without
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5173/sprites/pokemon-champions/Incineroar.webp   # 200
docker compose logs --tail 20 planner
```

The health check fetches the page, checks it is the planner's, and fetches the script and stylesheet it names. It does not look at the feed: the planner works without VGC Meta, and Top teams then says so. Docker does not restart a container for being unhealthy, only for exiting.

## Update and roll back

Every image is tagged with its commit, and `.env` says which one runs. An update adds an image and overwrites none, and a plain `docker compose up -d` keeps to the one in `.env`. Root shell, in the stack folder:

```bash
# update: build the new commit under its own tag, and only then switch .env to it
git pull --ff-only && git status --short     # must list no files: the tag has to mean the commit
grep ^PLANNER_TAG= .env                      # note it: this is the way back
sha=$(git rev-parse --short=12 HEAD)
{ docker image inspect "vgc-planner:$sha" >/dev/null 2>&1 || PLANNER_TAG=$sha docker compose build; } &&
  sed -i "s/^PLANNER_TAG=.*/PLANNER_TAG=$sha/" .env && docker compose up -d --wait

# roll back: an older tag; nothing is built
docker image ls vgc-planner                  # the tags this host has
sed -i "s/^PLANNER_TAG=.*/PLANNER_TAG=<older tag>/" .env && docker compose up -d --wait
```

⚠️ Never run a bare `docker compose build` after `git pull`: it would build the new commit under the OLD tag, the one still in `.env`. Old images are removed by hand and by name (`docker image rm vgc-planner:<tag>`), keeping the one that runs and the last good one.

Nothing on the server has a schema, so any version can replace any other. Browser data is different: a newer app may save the library in a newer format, so **Export all** before an update that changes `LIBRARY_SCHEMA_VERSION` in `src/domain/codec.ts`. `docker compose down` is safe (the sprites are a bind mount, and the `vgc` network is external). The open tab keeps its old version until it is reloaded.

## Backup

| What | Where | Backup |
|---|---|---|
| Teams, gameplans | each browser | **Export all** (above). The only copy; no server job can take it |
| Icons | `${VGC_DATA}/planner/sprites` | none needed: regenerated with `npm run sprites`, or copied from a checkout |
| Settings | `.env` (no secrets) | none needed: only `PLANNER_TAG` has no default, and it is the commit to run |
| The app | git | — |

So this stack has no `vgc-planner-data` volume and writes nothing under `/srv/backup/vgc-planner` (a folder the owner could keep his **Export all** files in), and it has no secret file to create.

## How it is locked down

Loopback port only · uid 101 · read-only root with a 16 MB `/tmp` in memory · all capabilities dropped · no-new-privileges · 0.5 CPU, 64 MB, 32 processes · logs 3 × 10 MB, without query strings (share links carry a token there) · cookies are not passed to the feed · `.dockerignore` lets in only what the build reads, so `.env`, `.dev.vars`, `.wrangler`, `node_modules` and the artwork cannot reach the image · base images pinned by digest (Node 22.23.5: `engines` asks for 22.12 or newer and the types are for 22; the PC runs 24.11.1).

## What was tested (2026-12-01, Docker Desktop 29.1.3, made-up data)

| Check | Result |
|---|---|
| Image | 10.8 MB compressed, 40.4 MB on disk, linux/amd64 (12.4 and 46.2 MB from the umask 077 checkout below) |
| Idle | 2.8 to 3.6 MB (`docker stats`), 0.00% CPU, 3 processes; VmRSS 6.8 MB master + 3.9 MB worker, mostly shared |
| A 1.2 MB feed of 2,000 made-up teams | arrives whole (same SHA-256), plain, gzipped, and to three slow clients at once; nginx spools it in `/tmp` and says so in a [warn] line, which is normal |
| Update and rollback by tag in `.env` (test names, two made-up tags) | forward, back, plain `up`, forward: each time the right image and label, healthy, and neither image's ID changed. No `PLANNER_TAG`: refused with a sentence |
| Network missing | `network … declared as external, but could not be found`; after `docker network create`, healthy |
| Built with BuildKit from a checkout made under umask 077 (files 0600, folders 0700) | config 0644, health script 0555, every served file readable by uid 101, healthy |
| `CONNECT_SRC_ORIGIN` unset | the headers file and the served policy identical to before the argument existed (SHA-256, `cmp`) |
| `?import=http://127.0.0.1:4410/…` in Chromium | unset: blocked by the CSP, and the dialog says it could not be reached. Set to that origin: the request goes out. Set to a bad value: the build fails |
| Start, restart and recreate to healthy | 1.4 to 2.7 s |
| `kill -9` of nginx inside the container | Docker restarted it, healthy again in 1.4 s |
| Feed container gone | feed 502 in under 4 s; planner stays healthy, and starts without it |
| VGC Meta's feed server code (its Docker branch's draft, run in a Node container on the shared network with a made-up feed) | feed and pastes 200 through the proxy; `library.json`, `health` and other paths refused |
| Page without its bundles | health check fails and names the missing file |
| Chromium, desktop and emulated phone | Top teams through the proxy with icons, team made, Export all, import into a second profile, survives a reload, no page error or CSP violation; the only console errors are the two 404s from `/api` |
| Plain http at a name that is not this machine (2026-12-01 09:16, headless Chromium, desktop and emulated phone, `isSecureContext` false) | Top teams, team made, the three Copy buttons (each pasted back), a made-up backup imported, download. The same run on the image before: no message at all from the top bar's Copy, an error from the dialog's. Two console lines are normal: the ignored `Cross-Origin-Opener-Policy` and the 404s from `/api`. NOT tried: Copy link (needs an account), a real phone, Safari, Firefox |
| `npm run check` | 330 of 330 before, 336 of 336 after (six new tests) |
| `npm run test:e2e` against the container | stops where KI-1 says it does (that entry's 2026-12-01 line) |
