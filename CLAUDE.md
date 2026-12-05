# @beedywool/kit

The shared web part of the 18 beedywool apps (and, under `server/`, their shared server part). It
replaces the copies each app kept of the template's components and lib. **Read
[docs/design.md](docs/design.md) before changing anything visible**: every rule (colors, type,
shape, gaps, layout, motion, scroll, folding, components, writing) is there.

## In an app: never edit a kit file

The kit lives in the app's `node_modules`; a change made there is lost at the next install, and a
copied-and-changed kit file drifts the way the template copies did. What differs between apps goes
through an extension point instead:

| Need                                | Extension point                                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| The app's name, wordmark, id, mark  | `app.use(kit, { app, mark })` (`lib/kitConfig.ts`)                                                                         |
| Icons                               | `web/src/icons.ts` (`ICONS` + `IconRegistry`), `npm run icons`; remap a kit name there                                     |
| Another language, other wording     | `text` at install or `setKitText()` (`lib/kitText.ts`): every word of the kit, nowhere else                                |
| Theme storage key, default seed     | `theme` at install (`lib/theme.ts`, `ThemeConfig`)                                                                         |
| Notifications to the Launcher       | Opt-in: `theme.launcher: { notifications, relay }` and `launcherLink`; leave out when the app has none                     |
| App lock, push, storage connections | Optional features, off by default: `lock: true`, `PushControl`, `StorageCard`; nothing runs unless used                    |
| Personal API tokens                 | Opt-in: server `createServer({ tokens: { scopes } })` + `scoped('x:read')` routes; web `settings: { tokens: true }`        |
| API base, headers, error reading    | `api` at install (`configureApi`)                                                                                          |
| Settings page: tabs and cards       | `SettingsPage` props (`tabs`, `auth`, `push`…) and slots (`general`, `account`, `admin`, `tab-<id>`, `appearance`, `push`) |
| Sections, badges, top bar content   | `AppShell` props (`nav`, `brand`, `topbar`…) and slots (`topbar`, `topbar-end`, `overlay`, `backdrop`)                     |
| A component's look in one app       | Its CSS variables (`--select-bg`, `--snackbar-bottom-phone`, `--dlg-surface`, `--fab-bottom`…)                             |
| Extra fields on a kit type          | Declaration merging: `declare module '@beedywool/kit/lib/types' { interface SessionUser { … } }`                           |
| Service worker settings and routes  | `self.KIT_SW = { … }` in the app's `public/sw.js` (`web/public/sw-kit.js` lists them)                                      |
| A native shell's updates (an APK)   | `updates` at install (`lib/appUpdate.ts`, `githubReleaseUpdater`), with `pwa: false` and `settings: { appCard: false }`    |

When none fits, add the extension point to the kit (a prop, a slot, a CSS variable, a hook, a
kitText word), release it, then use it from the app. An app-only piece stays in the app's own
files, under a name that doesn't shadow a kit file.

## Working on the kit

- **Every app gets the change.** A fix for one app must not change another's look or behaviour
  unless it is the generic improvement; app-specific needs become extension points, off by default.
- **Words**: every visible or spoken word goes through `kt()` (`lib/kitText.ts`), one block per
  module. Never a second mechanism (no per-component `strings`, no `say()`).
- **Identity**: kit files read `kitApp()` / `kitMark()`, never an app module. Anything keyed by the
  app's id is read when used, not at import (`configureKit` runs at install).
- **Imports are relative** inside the kit (`./Icon.vue`, `../lib/motion`), never `@/…`. Lib files
  imported by a node test use `.ts` extensions (`./kitText.ts`); their tests import only node and
  type-only Vue, so `npm test` runs without Vue installed.
- **Web is source, server is built**: no build step for `web/` (`web/vite.js` is plain JavaScript:
  Node loads Vite's config and won't strip types inside `node_modules`). `server/src` is erasable
  TypeScript with `.ts` imports, built to `dist/server` (JS + `.d.ts`) by `npm pack`; never commit
  `dist/`. Nothing in `server/src` touches the database or the environment at import: modules read
  `app()` (`defineApp`) when used. Push, storage and media are their own entry points, so an app
  without them never loads web-push, telegram or undici.
- **Environment**: plain variable names; an app's old names are a fallback only (`envPrefix`,
  `oldEnvVars`), so no deployment breaks.
- **Dialogs**: `M3Dialog` (floating, small and light dialogs) and `M3FullscreenDialog` (full screen on
  a phone, for big dialogs with lots of content or actions). Both, in every app; not a switch.
- **Icons**: the kit's names are `BASE_ICONS` in `lib/icons.ts`, one `name: 'ligature',` per line
  (the build script greps that shape). No icon drawn in code; SVG entries only for brand marks.
- Mobile first: check 360 px, the phone bottom bar (≤ 760 px), the rail, one column under 900 px.
- Code style: the template's. Prettier formats (4 spaces, single quotes, semicolons, 120 columns),
  ESLint checks; English comments saying why. No `any`.
- `demo/` shows every component: add a new one to its Components (or Media) page. Before a commit:

```sh
npm run check && npm test && npm run format:check && npm run lint
cd demo && rm -rf node_modules/@beedywool/kit && npm install && npm run build
```

Heavy commands (vue-tsc, vite build, a dev server) one at a time, under
`systemd-run --user --scope -p MemoryMax=3G`.

## Screenshots

Agents leave screenshots of what they built in `screenshots/<version>/<feature>/` (git ignores
it), taken from the running demo at 360 px and ≈ 1200 px, light and dark, numbered in viewing order.

## Releases

The version in `package.json` is the release: bump it, commit, tag `v<version>` and push the tag.
`.github/workflows/release.yml` runs the checks, `npm pack` and attaches the tarball to the release;
apps depend on that tarball's URL. A change that needs an app to pass something new says so in the
commit message.

Then bring every app onto it, one at a time, from this machine:

```sh
node tools/rollout.mjs --dry-run --panel   # what it would do
node tools/rollout.mjs --panel             # the latest release (or: node tools/rollout.mjs 0.2.1)
```

`tools/apps.json` lists the apps (path, repo, branch, the folders whose `package.json` carries the
kit, the checks). Per app it refuses a dirty tree or another branch, pulls, rewrites the kit URL,
runs `npm install` and the checks (each under the 3 GB cap, server tests with a temporary
`DATA_DIR`), commits "Kit <version>" and pushes; a failing app is reset and the reason recorded. A
changed `server/data` stops the whole rollout (a copy is in `~/.cache/kit-rollout/data-backup/`).
`--panel` then tags a new vps-admin-client version and pins it in VPS-Admin (`web/panel.pin`):
never tag or release VPS-Admin itself, that updates the owner's servers. `--only a,b`, `--skip a,b`,
`--no-push`. The summary goes to `rollout-logs/` (ignored). A new app goes into `tools/apps.json`.
A failure that comes from the kit is fixed here: patch release, then run it again.
