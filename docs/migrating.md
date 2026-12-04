# Moving an app onto the kit

How an app that still carries copies of the template's files moves onto `@beedywool/kit`. Already
moved (use them as worked examples): app-template (67f118f), verse (3fab1dd), cadence (8d472a2),
frames (68d664d), press (8c490c2), lights (8055830), stash (6787b4d), lock (cf22b4d), forge (4654539).

## Goal

The app keeps only what is its own: views, router, `app.ts` (name, mark, `NAV`, `THEME`),
`icons.ts`, its own components, lib and routes, `public/sw.js` written as `self.KIT_SW = {…};
importScripts('/sw-kit.js')`, and `tools/scan.config.mjs`. Every copy of a kit file goes; the app
imports the kit's version. Compare each app file with the kit's file of the same name to see what
the app changed, and pass that through an extension point (install options, props, slots, CSS
variables, `kitText`, `createServer` options and hooks; the table is in CLAUDE.md).

## Owner's decisions (2026-12-03)

- **Kit look wins**: small visual differences (spacing, icon choice, a circle behind an icon,
  padding, standard error wording) converge on the kit's look. Don't add kit options just to keep
  an app's old look. Keep the app's behaviour; ask the owner only about changes to how the app works
  or what it says. Fix real regressions (broken layout, missing content, a feature that stops working).
- Short chip wording "1m / 5m / 15m".
- An app announces notifications to the Launcher only if it really has notifications.
- RollingText rolls everywhere. ProgressBar's `null` is the sweep.
- Dialogs: `M3Dialog` floats (small, light dialogs), `M3FullscreenDialog` is full screen on a phone
  (big dialogs with lots of content or actions). Chosen per dialog, in every app.
- Every app gets the phone bottom bar (Roundbar too). Marks are filled (PoGo Utils too).
- VPS-Admin moves from inline SVG icons to the icon font.
- Escale's server gets the template's `/admin/allowlist` and `/admin/users` and uses the kit's AccessCard.
- Forge uses the kit's ProgressBar sweep (pass 0 for an empty bar).
- Old env names (`ESCALE_*`, `LOCK_*`, Stash's) keep working through the kit's fallback.
- Invite links use the kit's `allowByInvite` (a removed address stays out), never `addAllowed`.
- Parcel and Lock keep their own push stores through `usePushStore()` for now.
- VPS-Admin, Roundbar and vps-admin-client keep their own API clients (other protocols); their web
  clients use everything else.

## Rules

- **Never edit a kit file inside the app.** If the kit lacks an extension point, add it here (off
  by default, no change for other apps), run the checks below, bump the patch version, commit,
  push, tag `v<version>`, push the tag, wait for `gh run watch` to succeed, then point the app at
  the new tarball (`web/`, `server/` and root `package.json`).
- **The owner's data**: before anything, copy the app's `server/data/` to a backup folder outside
  the repo. Server tests and dev runs use a temporary `DATA_DIR`, never `server/data`. At the end,
  check `server/data` is unchanged.
- **Never touch a real device or service** beyond reading: no print jobs (Press), no Bluetooth scan
  or connect (Lights, Lock), no printer actions, no Drive/Telegram/Nextcloud writes, no ssh.
- Heavy commands (vue-tsc, vite build, dev servers, docker build) one at a time, under
  `systemd-run --user --scope -p MemoryMax=3G`. Don't run jumpscan or aligncheck: one full pass
  runs after every app is moved.
- Commit on `main`, no Co-Authored-By line, push to `origin main`.

## Lessons from the apps already moved

- `sw.js` must not declare `const APP` (or any name the kit's engine declares): the worker fails to load.
- The kit's ESLint config is stricter than old copies: fix what it finds in the app's own code.
  Errors with `cause` need the ES2022 lib in `web/tsconfig.json`.
- Web node tests that import kit TypeScript use `tools/node-test-hooks.mjs` (Node won't strip
  types under `node_modules`).
- Old server tests could write into `server/data` (it happened in Verse and Lock). `server/src/app.ts`
  must not open the database or read the environment at import; the migration runs from
  `index.ts`. A `server/test/setup.ts` sets a temp `DATA_DIR` before anything imports the app.
  Check `server/data` after the FIRST test run, not only at the end.
- Keep an app's existing env names in `.env.example` and `docker-compose.yml` (the deployed
  environment uses them; the kit's fallback reads them). Don't rename deployed variables.
- In `AUTH=none`, Access lists a "Local account" row and the phone top bar is 8 px taller: both expected.

## Verify before committing

- Root: `npm run format:check` and `npm run lint` clean.
- Web: `npm run build` and `npm test`. Server: `npm run check` and `npm test`.
- `docker build` succeeds with no git and no token (if the app has a Dockerfile).
- Run the app (server with `AUTH=none`, or as its README says) and screenshot its main pages at
  360 and 1200 px, light, BEFORE (a worktree of the old HEAD) and AFTER, into
  `screenshots/<web version>/kit-migration/` (with `before/`). Compare them; stop every server.

The final report gives line counts before and after for `web/src` and `server/src`, each check
with its exact outcome, the visible differences left and why, kit releases made and why,
questions for the owner, and anything not done.
