// tools/node-test-hooks.mjs: an app's node test loads a kit lib module from node_modules, where
// Node itself refuses to strip types. For the apps still tested with `node --test`: the check runs
// Node itself (Bun, which runs these tests, strips types everywhere and needs no hook).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
/** Node on the PATH, or null (a machine with only Bun: nothing to check there). */
function nodeBinary(): string | null {
    try {
        execFileSync('node', ['--version'], { stdio: 'ignore' });
        return 'node';
    } catch {
        return null;
    }
}
const node = nodeBinary();

test('a kit lib module loads from node_modules with the hook, and not without it', { skip: !node }, () => {
    const app = mkdtempSync(join(tmpdir(), 'kit-hooks-'));
    const kit = join(app, 'node_modules/@beedywool/kit');
    mkdirSync(join(kit, 'web'), { recursive: true });
    cpSync(join(root, 'package.json'), join(kit, 'package.json'));
    cpSync(join(root, 'web/lib'), join(kit, 'web/lib'), { recursive: true });
    cpSync(join(root, 'tools'), join(kit, 'tools'), { recursive: true });
    const script = join(app, 'check.mjs');
    writeFileSync(
        script,
        "const { bytesToB64url } = await import('@beedywool/kit/lib/b64url');\nconsole.log(bytesToB64url(new Uint8Array([251, 255])));\n"
    );
    const run = (args: string[]) =>
        execFileSync(node!, [...args, script], { cwd: app, encoding: 'utf8', stdio: 'pipe' }).trim();
    assert.equal(run(['--no-warnings', '--import', '@beedywool/kit/tools/node-test-hooks.mjs']), '-_8');
    assert.throws(() => run([]), /ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING/);
});
