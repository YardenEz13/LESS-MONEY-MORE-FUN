# Architecture

What exists, why it's shaped this way, and where the sharp edges are.

## Shape

```
collected/*.jsonl ────────┐   scripts/ collect easy.co.il, the official catalogs, the malls
                          │
packages/extraction  ─────┤   scrape → Gemini (strict schema) → confidence gate
  sources.json            │              │              │
  src/scrape.ts           │        data/generated/   review-queue.json
  src/extract.ts          │        benefits.json     (verify:auto, or npm run review)
  src/collected.ts        │              │
  src/store.ts            │   publish:catalog → data/benefits.json → verify:auto
  src/verify.ts           │
                          ▼
packages/core ─── evaluateBenefit / rankBenefits / geo / url / format
                  verification / watch / mallFilter / combos / search
                          ▲
apps/mobile ──────────────┘   onboarding · home · mall · detail · till · share
                              · watch · advisor · settings · stats
api/advisor.ts ── holds the advisor's Gemini key when the app should not
```

`packages/core` is the only place that decides whether a benefit applies. The
pipeline, the automatic verifier, the geofence handler, the share resolver, the
price watch and every screen all call into it, so there is exactly one
definition of "eligible" to get right.

## The decisions that shaped it

### Conditions are the interface, so the engine reports every one of them

`evaluateBenefit` returns a `gates` array: one entry per stated condition, each
carrying the verdict the engine reached — `met`, `pending`, or `blocked` — plus
a chip-sized label and a full sentence. `blockers` and `requirements` say what
went wrong; gates say what was *checked*, including the checks that passed.

The UI needs the passes. "7 conditions, 2 on you, 2 already satisfied" is a
useful thing to read at a till; a list of caveats with no denominator is not.

A pending gate also carries `actionable`: true when the user can still change
the outcome before paying (top up the basket, issue a voucher), false for
caveats they can only note (no stacking, excluded categories, a discount cap).
`actionsRequired` is the actionable subset, and it — not `status` — is what the
list screen counts. Counting caveats made every benefit look conditional and
the "ready now" figure sat permanently at zero, which is how the distinction
was found: by looking at the screen.

### An unknown condition is never resolved in the benefit's favour

`evaluateBenefit` returns one of three states, not a boolean:

| status | meaning |
|---|---|
| `eligible` | every stated condition is known and satisfied right now |
| `conditional` | nothing is violated, but the user must still satisfy or verify something |
| `blocked` | a stated condition is violated right now |

A benefit with `min_spend: 150` and an unknown cart is `conditional` with the
requirement spelled out — never `eligible`. A T&C that says nothing about
stacking produces `stacking_unknown`, not "stacks: yes". This is the whole
mechanism behind KPI #2: the app is allowed to be vague, it is not allowed to
be wrong.

### The catalog can go stale, so staleness is a condition

`last_verified_at` is not decoration. Past 14 days a benefit carries an
"unverified recently" note; past 45 days it stops being surfaced at all. Offers
in the `public` program (mall sales, deals open to anyone) run on 7 and 21,
because they end without notice and a stale one is shown to everybody
(`freshnessFor`). A committed JSON bundle ages whether or not anyone re-runs the
pipeline, and an expired benefit shown confidently costs the user a trip.

### Two gates guard the same failure

Low-confidence extractions are held back twice — once in the pipeline
(`partitionByConfidence` routes them to the review queue instead of the store)
and once at read time (`evaluateBenefit` blocks `confidence_score < 0.85`
unless `reviewed_by_human`, or unless the automatic verifier stored a
`confirmed` verdict on the row). The second gate is redundant by design: it
means a hand-edited catalog file cannot bypass the first one.

### Machine evidence replaces the review keypress

`npm run verify:auto` (`packages/extraction/src/verify.ts`) gathers evidence —
a dated snapshot the collector saved, or one honest live fetch — and the pure
rules in `packages/core/src/verification.ts` turn it into `confirmed`,
`unverified` or `rejected`, stored on the row as `verification`. `rejected`
blocks the row; `unverified` shows it with "לא מאומת" and `rankBenefits` never
puts it above a confirmed offer. A run that would take down more than 30% of
what it judged writes nothing (`changeGuard`), and `--revert` restores the
previous catalog. `docs/DATA_SOURCES.md` has the evidence rules.

### Ranking discounts the headline by how sure we are

`rankBenefits` orders by proof first (unverified last), then by how much is
left to do (nothing, then a step, then blocked), then by `expectedRate`: the
stated rate scaled down to 0.7 as the row ages toward stale and into 0.5–1 by
the extractor's confidence. Same offer listed twice (`offerKey`) shows once.

### Geofences are the nearest places, malls and shops alike

The PRD fenced malls only, and the malls held 6% of catalogued branches, so a
shop on a high street never reminded anyone of anything. `nearestFences` now
ranks the 14 malls in `data/venues.json` (200–350 m radii) together with one
fence per merchant at its nearest branch (`shop:<merchantId>`, 150 m) and arms
the nearest 20 — the OS cap — re-picking them once the user has moved 5 km from
where they were chosen. A merchant with no branch coordinates cannot be fenced.

Entering a fence is necessary but not sufficient. `shouldNotifyForVenue`
additionally requires 3 minutes of dwell (GPS drift re-fires enter events
constantly), a 12-hour per-place cooldown, outside quiet hours (22:00–08:00),
and at least one benefit to actually name.

### Channel is context, not a guess

A geofence entry leaves `channel` unset — standing in a mall says nothing about
whether you'll buy at the till or on your phone, so an online-only benefit
shows as `conditional` with "תקף באונליין בלבד". A share-sheet resolution pins
`channel: 'online'`, so an in-store-only benefit is genuinely blocked and never
shown. Same engine, different context.

### Weekday numbering is 1=Sunday

Israeli T&C say "א׳-ה׳". `valid_days: [1,2,3,4,5]` means Sunday–Thursday
throughout: schema, prompt, engine, and UI. All day/hour comparisons resolve
through `Asia/Jerusalem` via `Intl`, never `Date#getDay` — a phone in another
timezone must not change which benefits apply.

### Zero-auth is enforced by absence

The profile is a list of club ids in `AsyncStorage`. There is no account and no
server of ours that stores anything about the user. Three things do touch the
network, each for a stated reason: over-the-air updates (`expo-updates`) fetch
the bundle and catalog; the price watch fetches the product pages the user chose
to watch, from the phone, as a browser would; and the advisor, opt-in per
question, sends the question, merchant names and a city to Gemini (directly, or
through `api/advisor.ts`), with clubs as per-request aliases and catalog ids as
ordinals so the club list never leaves the device. Punches, mutes, the watchlist
and the usage log stay in `AsyncStorage`. If a sync feature ever lands, that's
the property it has to argue with.

## The look

The design system is the punch ticket, in `apps/mobile/src/theme.ts`. Each
benefit is a ticket on a roll: a flat stock (`stock`: coral, marigold, mint,
sky, orchid, bone) handed out from the clubs this person holds, with ink text on
every stock at 4.5:1 or better, on a warm paper ground (`ticket.ground`). Flat
fill only; depth is a hard "overprint" band in the same hue one step down
(`stockDeep`, `deepOf`), never a blur. Mint is money kept, marigold the step
still yours to do, and a condition the terms fail is the dead grey of a void
ticket with the void red on it. Every colour in the app comes from `stock` and
`ticket`, so a re-skin is that block and nothing else. Club crests take hues by
`Program['category']` (`crestColors`), never a green, yellow or red that could
read as a ruling.

The type is three faces, all bundled so first launch needs no network. **EFT
OffSet** sets headlines and every figure. Its own Latin is a serif that shares
nothing with the Hebrew and maps `&` to ₪ ("Golf & Co" became "Golf ₪ Co"), so
Latin runs inside a headline switch to **Karantina** (`latinFace`). **FL Eitan
Round** sets body and interface text and draws its own Latin to match; it has no
600 weight, so semibold uses Medium rather than a faked weight. Figures carry
`tabular-nums lining-nums` and LTR bidi isolation.

The one device the app is built around is still the **condition strip**: each
stated condition as a round mark, the shape of the ticket's holes, in one of four
tones — satisfied, do this, note, violated — with the verdict also in words. It
is the gate model rendered directly. A step the user has done can be punched
(`state/punches.ts`); a punch counts until local midnight, and
`applyDoneSteps` feeds it back into the evaluation. Till mode
(`TillScreen.tsx`) is the same ticket full screen, held up to the cashier.

## Known gaps

- **iOS Share Extension is not implemented.** The resolver and UI are done and
  reachable via the `sbr://share?url=...` scheme; the native target is
  described in `SHARE_EXTENSION.md`.
- **`benefits.sample.json` is synthetic.** It is development fixtures only; the
  app bundles the real `data/benefits.json`. See `data/README.md`.
- **The extraction scraper is fetch + regex-to-text.** JS-rendered pages return
  too little text and fail loudly rather than silently producing an empty
  extraction. `scripts/collect-catalog.mjs` works around this before extraction
  (seeded offer URLs, local rendering of app-shell pages), and login-walled
  clubs still need a browser session.
- **Venue coordinates are hand-entered** mall centroids with guessed radii.
- **Automatic location reminders are unproven on a real phone.**
- **Till reports are not collected from phones.** There is no backend, so a
  report reaches the catalog only through `npm run unpublish`.
- **The store is JSON files.** No database yet; the schema in `packages/core`
  is what a real one would be built from.
