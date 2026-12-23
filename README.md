# @beedywool/kit

The shared look and pieces of the beedywool apps (Vue 3 + Vite PWAs with an Express server):
components, lib modules, styles, fonts, the service worker engine, the server's parts (sign-in,
headers, push, storage connections, media), the lint and format configs and the tools. The web part
ships as **source** (each app's Vite compiles the `.vue` and `.ts` files); the server part ships as
built JavaScript with types (`dist/server`, built by `bun pm pack`), because Node won't strip types
inside `node_modules` (apps still on Node keep working with it).

Bun installs, runs and tests the kit and the apps; oxlint lints, oxfmt formats, TypeScript 7 checks
the server.

The rules every piece follows are in [docs/design.md](docs/design.md). Working on the kit, or
adopting it in an app: [CLAUDE.md](CLAUDE.md).

## What's inside

| Path                        | What                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `web/index.ts`              | The install (`app.use(kit, …)`) and the config types                                            |
| `web/components/`           | Every shared component: shell, dialogs, menus, fields, folding, loaders, player, upload queue…  |
| `web/lib/`                  | One module per concern: api, theme, motion, kitText (every word), push, app lock, storage…      |
| `web/styles.css`            | Tokens, the M3 roles' baseline, every shared class                                              |
| `web/fonts/`                | Google Sans Flex (bundled by Vite from styles.css) and the kit's base icon subset               |
| `web/public/sw-kit.js`      | The service worker engine; the app's `public/sw.js` only holds its settings                     |
| `web/vite.js`               | The Vite plugin: serves and emits `/sw-kit.js`, keeps the kit out of dependency pre-bundling    |
| `server/src/`               | The server's parts, TypeScript; shipped built as `dist/server`                                  |
| `config/`                   | oxlint and oxfmt configs every app uses (ESLint and Prettier ones for apps not on Bun yet)      |
| `tools/node-test-hooks.mjs` | For apps still on Node: lets their node tests load the kit's lib modules from `node_modules`    |
| `tools/build-icons.sh`      | Builds the app's icon font subset from the kit's names and the app's                            |
| `tools/jumpscan.mjs`…       | Jump scan and alignment check engines (the app keeps `tools/scan.config.mjs`), badge, glyph     |
| `tools/readme-assets.py`    | README banner, sections and screenshots from the app's `tools/readme-assets.json` (Go apps too) |
| `demo/`                     | A small app showing every component (not published)                                             |

## Adopting it in an app

Each release (a new version on `main`) attaches `beedywool-kit-<version>.tgz` to its GitHub release
(`.github/workflows/release.yml`). In both `web/package.json` and `server/package.json`:

```json
"@beedywool/kit": "https://github.com/beedywool-vibecoded/kit/releases/download/v0.1.3/beedywool-kit-0.1.3.tgz"
```

No git needed in the Docker build, nothing built is committed here.

### Web

`web/vite.config.ts`:

```ts
import { kitPlugin } from '@beedywool/kit/vite';
export default defineConfig({ plugins: [vue(), kitPlugin()] /* … */ });
```

`web/src/main.ts`:

```ts
import { kit } from '@beedywool/kit';
import '@beedywool/kit/styles.css';
import './styles.css'; // the app's own rules and its icon @font-face
import { ICONS } from './icons';

createApp(App)
    .use(router)
    .use(kit, {
        app: { name: 'Parcel', brand: 'PARCEL', id: 'parcel' },
        mark: { glyph: 'parcel' },
        icons: ICONS,
        router,
        theme: { launcher: { notifications: '/alerts', relay: true } }, // only an app with notifications
        lock: false, // the app lock, when the app has it
        launcherLink: true, // notifications through the Launcher, when the app has them
        // text: { cancel: () => t('common.cancel') }, // another language
    })
    .mount('#app');
```

`web/src/icons.ts` (the app's own icon names, typed everywhere):

```ts
import type { IconMap } from '@beedywool/kit';
export const ICONS = { parcel: 'package_2' } as const satisfies IconMap;
declare module '@beedywool/kit/lib/icons' {
    interface IconRegistry extends Record<keyof typeof ICONS, true> {}
}
```

`web/public/sw.js`:

```js
self.KIT_SW = { app: 'parcel', name: 'Parcel' };
importScripts('/sw-kit.js');
```

Then import by path: `import M3Dialog from '@beedywool/kit/components/M3Dialog.vue'`,
`import { toast } from '@beedywool/kit/lib/ui'`. Add `"icons": "sh node_modules/@beedywool/kit/tools/build-icons.sh"`
to `web/package.json` and run it after adding an icon. Icons chosen as data (Roundbar's icon picker,
every glyph its device draws) go in the subset too: pass their ligatures in `ICON_NAMES` (comma or
space separated), shown with `<Icon :symbol="…" />`.

An app's tests run with Bun, which loads the kit's TypeScript from `node_modules` as it is:
`"test": "bun test --parallel ./src"`. (An app still on Node needs the kit's hook:
`node --import @beedywool/kit/tools/node-test-hooks.mjs --test 'src/**/*.test.ts'`.)

### Settings page

`SettingsPage.vue` is the whole settings page, the same tabs in every app: General (Appearance, App,
the app's `general` cards, About last), the app's own tabs, Account (when the app has sign-in) and
Admin (admins only). The route keeps the tab in the address:

```ts
// router.ts: meta.tabs keeps the page while its tab changes (pageKey in App.vue and scrollBehavior)
{ path: '/settings/:tab?', component: () => import('./views/SettingsView.vue'), meta: { title: 'Settings', tabs: true } }
// App.vue: <component :is="Component" :key="pageKey(route)" /> (pageKey from '@beedywool/kit/lib/settingsTabs')
// main.ts: app.use(kit, { …, lock: true, settings: { push: '/push', media: true } }) (auth: false: no sign-in)
```

```vue
<SettingsPage :tabs="[{ id: 'storage', label: 'Storage', icon: 'storage', component: StorageTab }]">
    <template #general><section class="card">…</section></template>
    <template #admin><section class="card">…</section></template>
</SettingsPage>
```

Off by default: `remember` (the page's own address reopens the tab last shown on this device),
`badges` (`{ account: 2 }`: a count on a kit tab, like an app tab's `badge`) and `only` (just these
tab ids, e.g. one tab while the app is closed).

About shows the app's version (its `web/package.json`) and the kit's, put in by `kitPlugin()`
(`kitPlugin({ appPackage: '../package.json' })` for another file); `appVersion()` and `kitVersion()`
(`lib/version.ts`) read them, 'dev' in tests. Recipe for an app's old cards: docs/migrating.md.

### Server

```ts
// server/src/app.ts: first import of index.ts and the tests
import { defineApp } from '@beedywool/kit/server';
export const APP = defineApp({ appId: 'parcel', appName: 'Parcel', port: 8086 });

// server/src/index.ts
import './app.ts';
import { createServer } from '@beedywool/kit/server';
import { notifyRouter } from '@beedywool/kit/server/notify'; // optional: push (add web-push)
import { storageRouter } from '@beedywool/kit/server/storage'; // optional: connections

const { listen } = createServer({
    permissions: { camera: true },
    push: notifyRouter(),
    storage: storageRouter(),
    routes: (app, requireAuth) => app.use('/api/items', requireAuth, items),
});
listen();
```

Environment variables have plain names (`SSO_ISSUER`, `ADMINS`, `STORAGE_SECRET_KEY`…); an app's
old ones still work as a fallback (`envPrefix: 'LOCK_'`, `configureSecret({ oldEnvVars: [...] })`).
Parcel and Lock keep their own push subscriptions with `usePushStore()`. An app that builds each
recipient's payload itself sends with `deliver(sub, payload, urgency, topic)` and `relayToKey(key, payload)`;
`notifyRouter({ ownerOf, testNotice })` takes a function of the request for a test that opens a page of its own
(Lock's keyholder links). VAPID variables follow `envPrefix` too (`LOCK_VAPID_PUBLIC_KEY`).
An app whose Google client already lists an older consent address keeps it:
`storageRouter({ driveCallback: '/api/media/drive/callback' })`, served with the router's
`driveCallback` handler behind sign-in (Stash). `/api/admin` comes after the app's `before`
middlewares, so an app closing its API for a while (Stash's schedule) closes it too.
Middleware that must see sign-in too (Forge's request language) goes in `early` (right after the
headers); `auth.sessionExtras(req, user)` adds the app's fields to `/api/session` (Forge's `lang`).

### Lint and format

`.oxlintrc.json`: `{ "extends": ["./node_modules/@beedywool/kit/config/oxlint.json"] }`, plus
`"ignorePatterns"` for what the app vendors. `oxfmt.config.ts`:
`export { default } from '@beedywool/kit/oxfmt' with { type: 'json' };` (or spread it and add to its
`ignorePatterns`). `tools/to-bun.mjs` writes both when it moves an app.

## Releases

Bump `version` in `package.json`, commit and push to `main`: the release workflow, which makes the tag,
attaches the tarball apps depend on. Then, on this machine, one command updates every app in
`tools/apps.json`, one at a time:

```sh
bun tools/rollout.mjs --dry-run --panel   # shows what it would do
bun tools/rollout.mjs --panel             # latest release; or give a version: bun tools/rollout.mjs 0.2.1
bun tools/rollout.mjs --only verse,press  # some apps; --skip a,b leaves some out; --no-push commits only
```

For each app: refuse a dirty tree or a branch other than its own, pull, point every listed
`package.json` at the release, `bun install` (`npm install` where a package has no `bun.lock` yet), run its checks (root format and lint, web build and
tests, server check and tests with a temporary `DATA_DIR`; each under
`systemd-run --user --scope -p MemoryMax=3G`), then commit "Kit <version>" and push. An app whose
checks fail is reset to where it was. If an app's `server/data` changes, the rollout stops.
`--panel` also tags a new vps-admin-client version and pins it in VPS-Admin (`tools/build-panel.sh
--pin`, Go checks, `web/panel.pin` committed and pushed; VPS-Admin is never tagged). It ends with a
table (app, old, new, result, reason), also written to `rollout-logs/`.

## Commands

```sh
bun install                 # the kit's lint and format tools
bun run test                # bun test, in parallel: web/lib, server/test and tools
bun run check               # the server's types (TypeScript 7)
bun run build               # dist/server (bun pm pack runs it)
bun run format:check && bun run lint
cd demo && bun run kit && bun run dev      # the demo on :5173
cd demo && bun run build                   # vue-tsc, then vite build
bun tools/to-bun.mjs ../app                # move an app to Bun (CLAUDE.md)
```

The demo installs the kit from the tarball `bun pm pack` makes (`bun run kit` packs and installs
it), exactly as an app sees it: only the `files` of `package.json`. Run it again after a kit change.
