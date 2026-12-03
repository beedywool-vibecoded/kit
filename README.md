# @beedywool/kit

The shared look and pieces of the beedywool apps (Vue 3 + Vite PWAs): components, lib modules,
styles, fonts, the service worker engine and the icon tool. Shipped as **source**: each app's Vite
compiles the `.vue` and `.ts` files, so there is no build step for the web part.

The rules every piece follows are in [docs/design.md](docs/design.md). Working on the kit, or
adopting it in an app: [CLAUDE.md](CLAUDE.md).

## What's inside

| Path                   | What                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `web/index.ts`         | The install (`app.use(kit, …)`) and the config types                                           |
| `web/components/`      | Every shared component: shell, dialogs, menus, fields, folding, loaders, player, upload queue… |
| `web/lib/`             | One module per concern: api, theme, motion, kitText (every word), push, app lock, storage…     |
| `web/styles.css`       | Tokens, the M3 roles' baseline, every shared class                                             |
| `web/fonts/`           | Google Sans Flex (bundled by Vite from styles.css) and the kit's base icon subset              |
| `web/public/sw-kit.js` | The service worker engine; the app's `public/sw.js` only holds its settings                    |
| `web/vite.js`          | The Vite plugin: serves and emits `/sw-kit.js`, keeps the kit out of dependency pre-bundling   |
| `tools/build-icons.sh` | Builds the app's icon font subset from the kit's names and the app's                           |
| `demo/`                | A small app showing every component (not published)                                            |

## Adopting it in an app

```sh
npm install github:beedywool-vibecoded/kit#v0.1.0
```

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
to `web/package.json` and run it after adding an icon.

## Commands

```sh
npm install                 # the kit's lint and format tools
npm test                    # node:test, every web/lib/*.test.ts
npm run format:check && npm run lint
cd demo && npm install && npm run dev      # the demo on :5173
cd demo && npm run build                   # vue-tsc, then vite build
```

The demo installs the kit as a packed copy (`install-links`), exactly as an app sees it. After a kit
change: `rm -rf node_modules/@beedywool/kit && npm install` in `demo/`.
