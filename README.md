# Smart Benefits Recall (MVP)

תזכורת בזמן אמת על הטבות, הנחות וגיפטקארדים שכבר יש לך — בלי חשבון, בלי ת״ז,
בלי חיבור לכרטיס האשראי.

Zero-auth contextual recall for Israeli club benefits. You declare which clubs
and cards you hold; the app reminds you when you walk into a mall or share a
shopping URL — and shows the conditions, not just the headline percentage.

Built from [`docs/PRD.md`](docs/PRD.md). The design decisions live in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Layout

| Path | What it is |
|---|---|
| `packages/core` | The condition engine — evaluation, ranking, geofence gating, share-URL resolution, verification verdicts, the price watch rules, mall filters and combos. Every other package calls into it. |
| `packages/extraction` | Scraper → Gemini extraction with a strict JSON schema → confidence gate → JSON store + review queue, plus the automatic verifier (`verify:auto`). |
| `apps/mobile` | Expo app: onboarding, the home roll, mall view, benefit detail, till mode, share result, price watchlist, advisor, settings, stats. |
| `api/` | `advisor.ts`, the optional server that holds the advisor's Gemini key. |
| `scripts/` | Collection, link checks, verification, publishing and shipping — one `npm run` script each (see the root `package.json`). |
| `collected/` | Raw collected pages: `easy/` (easy.co.il lists) and `catalogs/` (official club catalogs). Extraction reads these. |
| `data/` | Programs, merchants, venues, the shipped catalog `benefits.json`, and a **synthetic** sample catalog. See `data/README.md`. |
| `brand/` | The logo kit. |

## Getting started

```bash
npm install                # workspaces: core + extraction
npm test                   # vitest suites in core and extraction
npm run test:scripts       # the pipeline scripts' own tests
npm run typecheck          # core + extraction (the app is checked on its own, below)
npm run validate:data
```

### Environment variables

Names only. Set them in the environment. `verify:gemini`, `extract:catalog` and
`refresh-catalogs.ps1` also look for the Gemini key in a git-ignored `.env`
(see each script for which file), and Expo reads `EXPO_PUBLIC_*` from
`apps/mobile/.env` at bundle time; `npm run extract` reads only the environment.

| Name | Used by |
|---|---|
| `GEMINI_API_KEY` | `extract`, `verify:gemini`, `extract:catalog -- --gemini`, `api/advisor.ts`, the `data-refresh` workflow (as a repository secret) |
| `GEMINI_MODEL` | overrides the model (or, for `extract`, the comma-separated pool) |
| `GEMINI_CONCURRENCY`, `GEMINI_GAP_MS` | pacing for `extract:catalog`'s Gemini mode |
| `VERIFY_GAP_MS` | pacing for `verify:gemini` |
| `GEMINI_URL` | the Gemini web page `verify:chrome` opens |
| `EXPO_PUBLIC_GEMINI_API_KEY` | the app's advisor, inlined into the bundle (own phone only); `refresh-catalogs.ps1` also reads it from `apps/mobile/.env` |
| `EXPO_PUBLIC_ADVISOR_URL` | the app's advisor through `api/advisor.ts`; wins over the key |
| `FIRECRAWL_API_KEY` | `collect:catalog -- --transport firecrawl` only |
| `OBSCURA_BIN` | local renderer `collect:catalog` uses for app-shell pages |
| `OVERPASS_URL` | OpenStreetMap endpoint for `branches:osm` |
| `EASY_PROXY` | egress for `scrape:easy` |
| `EASY_BASE`, `EASY_DIR`, `EASY_GAP_MS`, `EASY_MAX_AGE_DAYS` | `validate:easy` |
| `SBR_ROOT` | repo root override for `verify:auto`, `publish:catalog`, `sync-easy-proof.mjs` and their tests |

### Run the extraction pipeline

```bash
# Dry run against local fixtures — no network, no model call
npm run extract -- --offline --scrape-only

# Real run (needs GEMINI_API_KEY)
npm run extract
npm run verify:auto -- --queue       # confirm queued rows on evidence (see below)
npm run -w @sbr/extraction review    # or work the low-confidence queue by hand
```

Output lands in `data/generated/` (git-ignored): `benefits.json` for anything
that cleared the confidence gate, `review-queue.json` for anything that didn't.

A run spreads its calls across a pool of Gemini models, because the free tier
counts its quota per model: `gemini-3.5-flash-lite`, `gemini-flash-lite-latest`
and `gemini-3.1-flash-lite` carry the run, and `gemini-4-hydrogen`,
`gemini-3.8-flash`, `gemini-3.6-flash` and `gemini-3-flash-preview` take the
overflow. A model whose daily quota is gone is dropped for the rest of the run.
`GEMINI_MODEL` replaces the pool and takes a comma-separated list. The pool is
`DEFAULT_MODELS` in `packages/extraction/src/extract.ts`.

### Confirming offers without a review queue

```bash
npm run verify:auto -- --offline --dry-run --queue   # judge on saved snapshots, write nothing
npm run verify:auto -- --queue                       # write verdicts into data/benefits.json
npm run verify:auto -- --revert                      # put back the catalog from before the last write
```

Every row ends `confirmed`, `unverified` or `rejected`, stored on the row as
`verification`. A confirmation clears the confidence gate the way a human
approval does; an unverified row is shown with a warning and never ranked above
a confirmed one; a rejected row is never shown. A run that would take down more
than 30% of what it judged writes nothing. The rules are in
`packages/core/src/verification.ts`; the details are in
[`docs/DATA_SOURCES.md`](docs/DATA_SOURCES.md), "Automatic confirmation".

### Re-checking stale offers with Gemini

```bash
npm run verify:gemini -- --venue azrieli_tlv --max 20   # dry run, writes data/generated/verify-report.json
npm run verify:gemini -- --write                        # move dates forward
npm run branches:osm                                    # dry run: chain branches from OpenStreetMap
```

`verify:gemini` (default model `gemini-3.1-flash-lite`, `GEMINI_MODEL`
overrides it) re-reads a stale offer's source page and moves `last_verified_at`
forward only when Gemini quotes the page word for word and the offer's number
is on it. It deletes nothing. It reads the key from the environment, then from a
git-ignored `.env` at the repo root, then `apps/mobile/.env`. `verify:chrome`
does the same check through the Gemini web app in a Chrome you are signed in to,
with no API key. Steps for both are in [`data/README.md`](data/README.md).

### Crawl the country, not one city

easy.co.il ranks a list by distance from wherever you ask, and caps a query at
100 businesses however wide the radius. One query per list is therefore one
*city's* worth of that list — which is why the first crawl came back with 2258
Tel Aviv businesses, 18 in Jerusalem and 16 in Haifa. Nothing was wrong with it;
it was run from one point.

```bash
npm run scrape:easy -- --cities                     # all 42 points, ~9h
npm run scrape:easy -- --cities חיפה,ירושלים         # a sitting at a time, ~14min per city
npm run backfill:merchants -- --write               # branches, cities, categories, labels
```

easy blocks the JSON endpoint per IP once a crawl gets greedy, and a blocked
crawl stops itself after three consecutive list failures rather than grinding
through the rest. The block is on the address, so any different egress clears
it — set `EASY_PROXY` to a VPN, a phone hotspot or a paid pool:

```bash
EASY_PROXY=http://user:pass@host:port npm run scrape:easy -- --cities חיפה
```

Offers union with what is already collected, so chunked runs accumulate instead
of overwriting each other. Retraction is `verify:catalog`'s job, plus the
freshness policy: an offer that stops being re-found keeps its old
`last_verified_at` and ages out on its own.

One list crawled from four extra points took Jerusalem from 18 businesses to
102, Haifa 16 to 93, Beer Sheva 10 to 94. `collected/easy` holds 80 lists.

### Collect the official catalogs, extract separately

Collection and extraction are split so the expensive half can be re-run without
re-crawling. `collect:catalog` writes one raw offer page per line to
`collected/catalogs/<program>.jsonl`. Its default transport is a plain fetch:
max.co.il's catalog *index* is an Angular shell, but every offer page under it is
server-rendered, so offer URLs are seeded from `scripts/seeds/<program>.txt` and
only the pages are fetched. A page that comes back as an empty app shell is
rendered locally with Obscura (`OBSCURA_BIN`) before it is skipped;
`--transport firecrawl` (needs `FIRECRAWL_API_KEY`) is the paid fallback for the
sources listed in `scripts/firecrawl-sources.json`. A login-walled club still
needs a browser session — see
[`docs/COWORK_SCRAPE_PROMPT.md`](docs/COWORK_SCRAPE_PROMPT.md).

```bash
npm run collect:catalog -- --all --limit 150      # every open source in firecrawl-sources.json
npm run extract -- --collected collected/catalogs/max.jsonl --program max --limit 25
npm run extract -- --collected collected/catalogs/max.jsonl --program max --all
```

Offers are keyed by the collector's `content_hash`, so a re-crawl only pays the
model for pages whose text actually changed. `--limit` defaults to 25 because a
first run against an 800-offer catalog should be a choice, not a typo.

### Collecting outside Gush Dan

easy.co.il geo-ranks its results, so a plain `npm run scrape:easy` returns the
region its own default location sits in — which is why the catalog was 84% Gush
Dan, with 16 branches in Haifa and 10 in Be'er Sheva. Anchor the crawl somewhere
else to add that region:

```bash
node scripts/scrape-easy.mjs --lat 32.7940 --lng 34.9896 --rad 15   # חיפה
node scripts/scrape-easy.mjs --lat 31.7683 --lng 35.2137 --rad 15   # ירושלים
node scripts/scrape-easy.mjs --lat 31.2530 --lng 34.7915 --rad 15   # באר שבע
node scripts/scrape-easy.mjs --lat 31.8014 --lng 34.6435 --rad 15   # אשדוד
node scripts/scrape-easy.mjs --lat 32.3215 --lng 34.8532 --rad 15   # נתניה
```

Roughly 20 minutes per city across all the lists. A run with coordinates
**merges** into what is already collected, so cities accumulate and the order
you run them in does not matter. A run **without** coordinates still replaces,
because that is the only way a business that closed ever leaves the file — so
run the unscoped crawl first and the regional sweeps after it, never the other
way around.

### Getting a benefit onto a phone

```bash
npm run publish:catalog -- --dry-run   # what would change
npm run publish:catalog                # merge into data/benefits.json
```

`data/benefits.json` is the catalog the app bundles and is **committed**, so a
fresh clone builds without ever running the pipeline. Promotion is a separate
step on purpose: it is the last point a human sees what is about to appear at a
till, and it refuses to publish anything still in the review queue.

Then push it to phones already in the field:

```bash
npm run ship:catalog     # validate:data, then eas update --branch production
```

**Why this is not optional.** Every benefit carries `last_verified_at`, and past
45 days `evaluateBenefit` blocks it. The catalog ships inside the JS bundle, so
a build that stops receiving updates crosses that line all at once — 206
relevant benefits become 0, on every phone, about six weeks after the last
publish. `eas update` replaces the bundle, and the catalog rides along with it;
without it, refreshing data costs a full store release.

Two things follow from that. `runtimeVersion` is `appVersion`, so bumping
`version` in `app.json` deliberately cuts existing installs off from further
updates — bump it for native changes only, never for a catalog refresh. And the
home screen names the failure rather than showing a blank list, so a phone that
did fall behind says so instead of looking empty (`catalogIsStale`).

First run on a machine needs an Expo account once, to create the project and
write `updates.url` into `app.json`:

```bash
cd apps/mobile && npx eas update:configure
```

`npm run ship:catalog` is not wired into `weekly-refresh.ps1`, which refreshes
collected data and stops. `refresh-catalogs.ps1` does ship: it runs twice a week,
collects the official catalogs, extracts, publishes, dates easy rows from their
link checks (`sync-easy-proof.mjs`), runs `verify:auto -- --queue --offline`,
then `validate:data` and the shipped-data test, and only then commits, pushes and
runs `ship:catalog`. Any gate failing restores the files it owns and publishes
nothing. It skips the phone update while app code or data has uncommitted
edits, because `eas update` would ship them too. A commit alone reaches no phone.

If that schedule dies, the weekly `freshness` job in `ci.yml` (Mondays 06:00
UTC) fails once the newest row is more than 14 days old, and GitHub emails the
repo owner, whether or not this computer is on.

**easy.co.il rows only stay live while easy answers.** Each takes the date of its
last real link check, and from about September easy has answered 403 from this
address. Those rows are hidden until `validate:easy` gets through again.

### Workflows

| Workflow | When | What |
|---|---|---|
| `ci.yml` | every push and PR | `validate:data`, `npm test`, `test:scripts`, typecheck, an offline extraction smoke run, and the app's own typecheck |
| `ci.yml` `freshness` job | Mondays | fails when the shipped catalog has gone stale (above) |
| `data-refresh.yml` | Wednesdays, or by hand | `verify` re-checks up to 60 stale offers with `verify:gemini` (needs the repository secret `GEMINI_API_KEY`); `branches` (by hand only) adds OpenStreetMap branches. Runs `validate:data` and `npm test`, then opens a **draft PR**; it never pushes to main. The verify report is kept as a run artifact. |
| `ios-unsigned.yml` | by hand | builds an unsigned `.ipa` on macOS for sideloading (below) |

### Install on a phone

Android: `cd apps/mobile && npx eas build --profile preview --platform android`,
then open the APK link on the phone. EAS deletes the file after 14 days; the
installed app is unaffected.

iPhone without the $99 programme: run the `ios unsigned` workflow, then sign the
artifact with Sideloadly. The signature lasts 7 days, so re-sign weekly; the data
survives. Catalog and JS updates arrive over the air in between.

Updates and the Android preview build are meant to carry no advisor key: the
repo is public and an update is downloadable, so `ship:catalog` runs with
`EXPO_NO_DOTENV` and a local `.env` is never inlined into one. The `ios unsigned` workflow is the exception,
for a personal sideload build only: it passes the repository secret
`GEMINI_API_KEY` into the bundle as `EXPO_PUBLIC_GEMINI_API_KEY`, where it is
readable, and the repository secret `EXPO_PUBLIC_ADVISOR_URL` wins over it when
set. For anyone else's phone, deploy `api/advisor.ts` with `GEMINI_API_KEY` set
and rebuild with `EXPO_PUBLIC_ADVISOR_URL`.

### Run the app

```bash
npm install            # at the repo root first: @sbr/core's own dependencies (zod) live there
cd apps/mobile
npm install
npm start              # or: npm run web
npm run typecheck      # the app's typecheck; the root one skips it
```

The app is not part of the npm workspace — Metro reaches `@sbr/core` and
`data/` through `metro.config.js` + the Babel module-resolver aliases.

Geofencing and Android notifications need a development build; in Expo Go they
are unavailable rather than off, and the app says so (`runtimeLimitation`).

### Turning the advisor on

The advisor needs a Gemini key, and it matters *where* the key lives:

```bash
# dogfooding on your own phone — key is inlined into the bundle and extractable
EXPO_PUBLIC_GEMINI_API_KEY=...

# anyone else's phone — key stays on the server, device sends only the question
EXPO_PUBLIC_ADVISOR_URL=https://<deployment>/api/advisor
```

`api/advisor.ts` is that server: it forwards the request body verbatim and adds
the key, so the prompt stays in the app where an `eas update` can change it. The
model is `gemini-3.6-flash`, named in both `apps/mobile/src/services/advisor.ts`
and `api/advisor.ts` (Google has answered `gemini-3.5-flash` with it since
October). It does not authenticate callers yet — an open endpoint with a key
behind it is fine for a closed test group and not for a store listing. Set
whichever you use before `npm start`; Expo inlines `EXPO_PUBLIC_*` at bundle
time, so a change needs a restart.

## What it actually does

**Condition-awareness over headline numbers.** The engine reports every stated
condition with its verdict — satisfied, up to you, or violated — so a card can
show its own terms instead of burying them. An unstated condition is never
resolved in the benefit's favour: `min_spend: 150` with an unknown basket shows
as "בקנייה מעל ₪150", not as a promise, and a T&C silent on stacking says so.

**Two gates before anything reaches a phone.** Low-confidence extractions go to
the review queue instead of the store, and the client refuses to display them
even if they somehow appear in the catalog — unless a person approved the row or
the automatic verifier confirmed it against its source. A row the verifier
rejected is never shown, and one it could not confirm is shown as unverified and
ranked below every confirmed one.

**Ranked by what you will probably get, not the headline.** `rankBenefits` puts
"nothing left to do" above "one step to do", then sorts by an expected rate: the
stated rate discounted for an ageing row and for an extractor that was unsure of
the terms.

**Staleness is a condition.** Past 14 days a benefit is flagged as unverified;
past 45 it stops being surfaced. Committed JSON ages whether or not you re-run
the pipeline. Offers in the `public` program — mall sales, happy hours, deals
open to anyone — age on a shorter clock, 7 and 21, because they are short by
nature, they stop without announcing it, and being granted to every profile
means a stale one is shown to everybody rather than to one club's members.

**Wherever you are, not ten malls.** Places are matched by branch coordinate,
so a shop on a high street counts the same as one inside a complex. The OS will
only monitor 20 regions at once, so the app arms the nearest 20 to where you
were and re-picks them when you have moved — plus a 3-minute dwell threshold, a
12-hour per-place cooldown, and quiet hours, because a geofence enter event on
its own is mostly GPS drift.

**At the mall and at the till.** The mall screen lists what you hold inside one
complex, with filters by category, offer type and spend, grouped by store, plus
combos that stack. Till mode puts one benefit full screen to hold up to the
cashier. A step you have done — a voucher issued, a card shown — can be punched
on the ticket, and the punch lasts until local midnight.

**Watch an item's price.** Share or paste a product page and the app re-reads
that page from the phone, no more than every six hours, and alerts on a real
drop (10% or ₪30 below the recent baseline) or a price under a target you set,
at most three alerts a day, outside quiet hours, with your best benefit there
stacked on the price. It also tells you when a new offer you hold appears at that
shop. The list stays on the phone.

**An advisor, opt-in per question.** Ask in Hebrew where to go for an errand and
Gemini picks from the catalog slice you already hold. Clubs travel as aliases and
catalog ids as ordinals, so the club list never leaves the device; the question
itself, merchant names and a city do.

## The look

The punch ticket. Every benefit is a ticket on a roll: a flat stock (coral,
marigold, mint, sky, orchid, bone) handed out by the clubs this person holds,
ink on every stock, on a warm paper ground. Flat fill only — no gradient, glass,
glow or soft shadow; depth is a hard "overprint" band one step deeper than its
stock, and separation comes from one-pixel rules. Mint is money kept, marigold
the step you still have to do, and a condition the terms fail is the dead grey
of a void ticket with red on it. A verdict is always a word as well as a colour.

The type is EFT OffSet for headlines and figures, with Karantina for the Latin
runs inside them, over FL Eitan Round for body and interface text, which draws
its own Latin. Every figure carries `tabular-nums lining-nums` and LTR bidi
isolation, so a price keeps its order inside a Hebrew sentence and a column of
them actually lines up.

The signature device is still the condition strip: each term a round mark, the
shape of the ticket's holes, in one of four tones — satisfied, do this, note,
violated — with its verdict in words beside it. A step you have done can be
punched. Every colour comes from `stock` and `ticket` in
`apps/mobile/src/theme.ts`, so a re-skin is that block and nothing else; details
in `docs/ARCHITECTURE.md`.

## Status

Phases 1–3 of the PRD are built. Phase 4 is the 30-day personal validation run;
the stats screen exists to make its KPIs readable without a backend.

Known gaps — iOS Share Extension needs a native target (Android works today,
`docs/SHARE_EXTENSION.md`), and the 14 mall coordinates in `data/venues.json`
are hand-entered. Branch coordinates come from the collector, the mall syncs
and OpenStreetMap and cover 1175 of 1185 merchants; the 10 without one can be
listed but never fenced. Automatic location reminders have not yet been proven
on a real phone.

The easy.co.il half of the catalog is still mostly Tel Aviv and Haifa (of 7964
collected easy records, 79 have a Jerusalem address and 46 a Be'er Sheva one)
until a full `--cities` crawl has been run. 469 of 1185 merchants have no
`categories` and so answer no category question, and 103 have no `label`.
Details in `docs/ARCHITECTURE.md`.
