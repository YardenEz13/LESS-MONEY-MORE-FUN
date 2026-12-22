# Less Money More Fun

Hebrew, RTL Expo app that shows which club and card benefits a person already holds. `README.md` covers the pipeline,
`docs/ARCHITECTURE.md` the design decisions.

- **Type checking the app:** `apps/mobile` is not a root workspace, so root `npm run typecheck` skips it. Run
  `npm run typecheck` in `apps/mobile`.
- **No AI key may ship in an update or an Android build.** The repo is public and bundles are downloadable. The one
  exception is the personal `ios unsigned` sideload build (see `README.md`).
- **Never bypass bot protection, and never fake a `last_verified_at`.** When easy.co.il answers 403, its rows age out
  until a real check gets through.
- **Design:** all colours come from `stock` and `ticket` in `apps/mobile/src/theme.ts`, never per screen. Flat fills
  only, ink on every stock, and a verdict is a word as well as a colour.
- **iPhone builds** go through the "ios unsigned" workflow plus Sideloadly, not EAS. `eas build` has no
  `--project-dir` flag.
- Commit or push only when asked.
