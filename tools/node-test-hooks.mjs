// For an app's node tests (node --test) that load a kit lib module, directly or through the app's
// own code: Node strips TypeScript types itself but refuses to inside node_modules
// (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING), and the kit's web part ships as source. This hook
// strips the kit's own .ts files the same way Node would. It works for the lib files the kit's own
// node tests load: relative imports with .ts extensions, no Vue. In the app's web/package.json:
//   "test": "node --import @beedywool/kit/tools/node-test-hooks.mjs --test 'src/**/*.test.ts'"
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const KIT = new URL('../', import.meta.url).href;
// Another copy of the kit, in a sibling package (a server test loading the web's own code, which
// imports the kit from web/node_modules: Lock's emergency kit test)
const OTHER = /\/node_modules\/@beedywool\/kit\/web\/(?:(?!\/node_modules\/).)*\.ts$/;
const ours = (url) =>
    (url.startsWith(KIT) && url.endsWith('.ts') && !url.includes('/node_modules/', KIT.length)) || OTHER.test(url);

registerHooks({
    load(url, context, next) {
        if (ours(url)) {
            const source = stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'));
            return { format: 'module', source, shortCircuit: true };
        }
        return next(url, context);
    },
});
