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
- The kit's lint config (oxlint) is stricter than old copies: fix what it finds in the app's own code.
  Errors with `cause` need the ES2022 lib in `web/tsconfig.json`.
- Tests run with Bun (`bun test --parallel`), which loads kit TypeScript from `node_modules` as it
  is. (An app still on Node uses `tools/node-test-hooks.mjs`; `tools/to-bun.mjs` moves it to Bun.)
- Old server tests could write into `server/data` (it happened in Verse and Lock). `server/src/app.ts`
  must not open the database or read the environment at import; the migration runs from
  `index.ts`. A `server/test/setup.ts` sets a temp `DATA_DIR` before anything imports the app.
  Check `server/data` after the FIRST test run, not only at the end.
- Keep an app's existing env names in `.env.example` and `docker-compose.yml` (the deployed
  environment uses them; the kit's fallback reads them). Don't rename deployed variables.
- In `AUTH=none`, Access lists a "Local account" row and the phone top bar is 8 px taller: both expected.

## Settings page (kit 0.3.0)

Every app's settings become the kit's `SettingsPage` (worked examples: app-template, verse 73c8d85,
cadence dcdef82, frames b41d349, stash d813dc4). The owner's
order, the same in every app: **General** (kit) · **the app's own tabs** · **Account** (kit, an app
with sign-in) · **Admin** (kit, admins only: Access, then every admin-only card the app already had, its
own server-side features like a VPN, a link or a session status included; never drop one). Map each old card:

| Old card                                                | Goes to                                                                                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Appearance (theme, seed), `SideBySideSetting`           | Kit's General: delete it; `settings: { media: true }` at install for side by side                                                |
| App (install, updates, check for updates)               | Kit's General (App, and About for the check): delete it                                                                          |
| The app's general options (language, units, sections…)  | `#general` slot: its cards, between App and About                                                                                |
| Drive / Telegram / Nextcloud (`StorageCard`), sources   | The app's own tab (`tabs`: `storage`, `sources`…), never Admin                                                                   |
| Wellbeing, downloads, privacy, anything with its topic  | The app's own tab, one per topic (a component, or the `#tab-<id>` slot)                                                          |
| Account (who you are, sign out), BlackLight link        | Kit's Account: delete it                                                                                                         |
| Notifications (`PushControl`)                           | Kit's Account: `settings: { push: '/push', pushAbout, pushDetailsHint }` at install (kit 0.3.5); delete the card                 |
| App lock (`AppLockSettings`)                            | Kit's Account (from `lock: true` at install): delete the card                                                                    |
| The app's per-account options                           | `#account` slot                                                                                                                  |
| A row of the app's in Appearance (HDR)                  | `#appearance` slot: rows at the end of the kit's Appearance card (kit 0.3.4)                                                     |
| Which notifications (kinds) beside PushControl          | `#push` slot: rows under the kit's notification switches (kit 0.3.4)                                                             |
| Access (`AccessCard`)                                   | Kit's Admin: delete it (`access-texts` for an app with its own words: Forge, PoGo Utils)                                         |
| The app's admin-only cards (incl. server-side features) | `#admin` slot, kept as they were (Stash: Server, VPN on this server, Lock link, Reddit badge); routes stay behind `requireAdmin` |
| A generic kit-style "server info" card, connections     | Not in Admin: connections (Drive, Telegram, Nextcloud) go to the Storage tab; only a generic server-info card is dropped         |

Steps:

- Route: `{ path: '/settings/:tab?', …, meta: { title, tabs: true } }`. In `App.vue` key the page with
  `pageKey(route)` and compare `pageKey(to) === pageKey(from)` in `scrollBehavior`
  (`@beedywool/kit/lib/settingsTabs`), or every tab switch replaces the whole page.
- Old links: `/settings?tab=x` (Stash) opens `/settings/x` on its own; `#hash` links to a card need
  a `/settings/<tab>` address instead. The Launcher's `notifications` path becomes `/settings/account`.
  A tab that went away (Stash's Privacy, now in Account) redirects in the app's router (`beforeEach`:
  `?tab=privacy` and `#people` to `/settings/account`); General through `?tab=general`, since `/settings`
  alone reopens the remembered tab.
- An app whose tabs came back on the device where they were last left keeps that with `remember`;
  a count on Privacy or Admin goes on the kit's tab with `badges`; `only` hides the rest (kit 0.3.2).
- An app without sign-in: `settings: { auth: false }`. General is Appearance, App, the app's `#general`
  cards, then its notifications and app lock, About last (kit 0.3.7); no Account, no Admin; the
  app's own tabs follow General, each with a `short` label. An app with its own sign-in (VPS Admin's
  panel) may give its last tab the id `account` (`/settings/account`) for it.
  An app whose colors come from elsewhere (Roundbar: the device's theme) sets `settings: { seed: false }`
  and puts its own row in `#appearance` (kit 0.3.8).
- Credits (where the app's data comes from) go in the `#about` slot: rows at the end of About. An
  app whose real version isn't its web build's passes `version` (Roundbar: its Go service's) (kit 0.3.10).
- Words: the kit's are English (`settings*`, `theme*`, `install*`, `about*`, `account*`, `signOut*`);
  an app in another language (PoGo Utils, Forge) passes them in `text` at install.
- `SettingsView.vue` shrinks to `<SettingsPage>` with the app's tabs and slots; the app's cards keep
  their own styles. A tab's own cards follow design.md (`.cols` / `.col`, no stretched card alone).
- Screenshots: each tab at 360 and 1200 px, light, as a member and as an admin (mock `/api/session`
  in the browser, or `AUTH=none` and `/auth/dev/as?user=ben` for a member), plus one `AUTH=none`,
  into `screenshots/<web version>/settings-tabs/`.

## Verify before committing

- Root: `bun run format:check` and `bun run lint` clean.
- Web: `bun run build` and `bun run test`. Server: `bun run check` and `bun run test`.
- `docker build` succeeds with no git and no token (if the app has a Dockerfile).
- Run the app (server with `AUTH=none`, or as its README says) and screenshot its main pages at
  360 and 1200 px, light, BEFORE (a worktree of the old HEAD) and AFTER, into
  `screenshots/<web version>/kit-migration/` (with `before/`). Compare them; stop every server.

The final report gives line counts before and after for `web/src` and `server/src`, each check
with its exact outcome, the visible differences left and why, kit releases made and why,
questions for the owner, and anything not done.

## API tokens (kit 0.5.0, opt-in)

Only for an app another app (Beacon) talks to. Server: `createServer({ tokens: { scopes: [{ id:
'scenes:read', label: 'Read your scenes', hint }] } })`, then each route open to tokens declares its
scope and is mounted **before** the app's `requireAuth` routes for that path:
`app.get('/api/scenes', scoped('scenes:read'), listScenes)`. Without a token the route checks the
session as usual; `requireAuth` never accepts a token, so every other route stays closed to it.
Tokens are kept hashed, per account, rate-limited (60 a minute by default), revocable; answers to a
token carry `Access-Control-Allow-Origin: *` (no cookies). Web: `settings: { tokens: true }` at install
adds the API tokens card to Account.
