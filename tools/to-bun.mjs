#!/usr/bin/env bun
// Moves one app (the template's shape: package.json at the root, in web/ and in server/) from
// Node + npm + ESLint + Prettier to Bun + oxlint + oxfmt, with Vite 8 and TypeScript 7 for the
// server (web/ keeps TypeScript 5.9: vue-tsc needs its API). Nothing is committed: the app's tree
// is left changed for review, with a summary of what was done and what needs a hand.
//
//   bun tools/to-bun.mjs ../stash                 the kit version of this checkout
//   bun tools/to-bun.mjs ../stash --kit 0.6.0     another release
//   bun tools/to-bun.mjs ../stash --no-checks     rewrite only
//   --kit-tarball F before the release exists: install the kit from F, the tarball `bun pm pack`
//                   made of the release's commit (byte for byte the release's: the pack is
//                   reproducible), then write the release URL into package.json and bun.lock
//
// The steps, in order:
//   1. refuse a dirty tree; install the app as it is with Bun (bun.lock from package-lock.json: the
//      same versions)
//   2. package.json scripts and dependencies, the kit URL, the oxlint and oxfmt configs in place of
//      eslint.config.mjs, .prettierrc.json and .prettierignore, the editor settings, the docs'
//      commands, the Dockerfile's standard lines (anything else in it is reported, not guessed)
//   3. bun install; every source file reduced to what it compiles to (tools/format-proof.mjs), oxfmt,
//      then the proof that the reformat changed only the layout (else: stop)
//   4. the checks: format, lint, web build and tests, server types and tests
//
// What an app on Bun has to know:
// - Every package folder gets a bunfig.toml (`[run] bun = true`): `bun run` then starts vite, vue-tsc
//   and oxlint on Bun, as the Docker build does, never on a Node the machine happens to have (Vite's
//   module-preload helper is the one output that tells the two apart). bunx needs its own --bun
//   (`bunx --bun cap sync android`: Capacitor refuses a Node older than 24).
// - `bun test` stops a test after 5 s where node:test had no limit: a slow suite passes --timeout.
// - A Dockerfile stage that runs `apk add` keeps node:24-alpine (Alpine 3.25, the Bun image is 3.24)
//   and copies bun in. Every Dockerfile and every workflow is converted.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kitUrl, rewriteKitUrl } from './rollout.mjs';

const KIT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KIT_PKG = JSON.parse(readFileSync(join(KIT_ROOT, 'package.json'), 'utf8'));
const BUN = `bun@${Bun.version}`;
const VERSIONS = {
    oxlint: KIT_PKG.devDependencies.oxlint,
    oxfmt: KIT_PKG.devDependencies.oxfmt,
    serverTypescript: KIT_PKG.devDependencies.typescript,
    vite: '^8.4.2',
};
const ESLINT_PACKAGES = [
    '@eslint/js',
    'eslint',
    'eslint-config-prettier',
    'eslint-plugin-vue',
    'globals',
    'prettier',
    'typescript-eslint',
];

// ---------------------------------------------------------------------------------------------
// Pure parts (tools/to-bun.test.mjs)

/**
 * `node [--import x]… --test 'a/*.test.ts' 'b/**\/*.test.ts'` → `bun test --parallel [--preload x] ./a ./b`.
 * The kit's node-test-hooks are dropped (Bun strips types in node_modules too); another --import
 * (the app's test/setup.ts) becomes --preload. Returns null for anything else.
 */
export function bunTestCommand(script) {
    const m = /^node\s+(.*?)--test\s+(.+)$/.exec(script.trim());
    if (!m) return null;
    const preload = [...m[1].matchAll(/--import[=\s]+(\S+)/g)]
        .map((x) => x[1])
        .filter((x) => !x.includes('node-test-hooks'));
    if (
        m[1]
            .replace(/--import[=\s]+\S+/g, '')
            .replace(/--no-warnings/g, '')
            .trim()
    )
        return null;
    const globs = [...m[2].matchAll(/'([^']+)'|"([^"]+)"|(\S+)/g)].map((x) => x[1] ?? x[2] ?? x[3]);
    const dirs = [];
    for (const g of globs) {
        const dir = g.split('/').filter((p, i, all) => i < all.length - 1 && !p.includes('*'));
        const d = './' + dir.join('/');
        if (!dirs.some((x) => d === x || d.startsWith(x + '/'))) {
            for (let i = dirs.length - 1; i >= 0; i--) if (dirs[i].startsWith(d + '/')) dirs.splice(i, 1);
            dirs.push(d === './' ? '.' : d);
        }
    }
    return ['bun test --parallel', ...preload.map((p) => `--preload ${p}`), ...dirs].join(' ');
}

/** Every other script: `node x` → `bun x` (node -e, node -p and a script file alike), npx → bunx. */
export function bunScript(script) {
    return script
        .replace(/(^|&&\s*|\|\|\s*|;\s*|\$\()node(?=\s)/g, '$1bun')
        .replace(/(^|&&\s*)npx\s/g, '$1bunx --bun ');
}

/** The server's scripts: watch mode and the .env file (Bun skips a missing one, as Node's -if-exists). */
export function bunServerScript(script) {
    return bunScript(
        script
            .replace(/^node --watch --env-file-if-exists=(\S+)/, 'bun --watch --env-file=$1')
            .replace(/^node /, 'bun ')
    );
}

/** Commands written in Markdown. */
export function bunDocs(text) {
    return text
        .replace(/\bnpm run\s/g, 'bun run ')
        .replace(/\bnpm test\b/g, 'bun run test')
        .replace(/\bnpm ci\b/g, 'bun install --frozen-lockfile')
        .replace(/\bnpm install\b/g, 'bun install')
        .replace(/\bnpx\s/g, 'bunx --bun ')
        .replace(/\bnode --test\b/g, 'bun test')
        .replace(/package-lock\.json/g, 'bun.lock');
}

/**
 * The Dockerfile's standard lines, in stages built FROM node:24-alpine (the template's two): the
 * image, lockfile, install, build, user and command. Installs skip dependencies' install scripts,
 * as npm does today (it runs none it wasn't told to approve): Bun would run the ones on its trusted
 * list, and bufferutil's tries to compile, with no compiler in the image. Other stages (a third-party Node program, a
 * Node binary copied into another image) are left as they are and reported: they need a person.
 */
export function bunDockerfile(text) {
    const notes = [];
    const src = text.split('\n');
    // A stage that installs system packages keeps node:24-alpine and gets Bun's binary copied in:
    // oven/bun's Alpine release isn't node's, and ffmpeg or LibreOffice must stay the ones they are.
    const keepsAlpine = new Set();
    src.forEach((line, i) => {
        if (!/^FROM\s+node:24-alpine\b/i.test(line)) return;
        for (let j = i + 1; j < src.length && !/^FROM\s/i.test(src[j]); j++)
            if (/\bapk add\b/.test(src[j])) keepsAlpine.add(i);
    });
    let bunStage = false;
    let ownUser = true;
    const lines = src.map((line, i) => {
        const from = /^FROM\s+(\S+)(.*)$/i.exec(line);
        if (from) {
            bunStage = from[1] === 'node:24-alpine';
            ownUser = !keepsAlpine.has(i);
            if (bunStage && !ownUser)
                return `${line}\n# Bun's binary on node's own Alpine (the system packages below stay the same)\nCOPY --from=oven/bun:1.4-alpine /usr/local/bin/bun /usr/local/bin/bun`;
            if (bunStage) return `FROM oven/bun:1.4-alpine${from[2]}`;
            if (/^node:/.test(from[1])) notes.push(`line ${i + 1}: ${line.trim()} (another Node image: left as is)`);
            return line;
        }
        if (/^\s*#/.test(line))
            return line
                .replace(/TypeScript run directly by Node 24/g, 'TypeScript run directly by Bun')
                .replace(/\bon Node 24\b/g, 'on Bun');
        if (!bunStage) {
            if (/\b(npm|npx|node)\b/.test(line) && !/node_modules|--chown=node|node:node|USER node/.test(line))
                notes.push(`line ${i + 1}: ${line.trim()} (not in a node:24-alpine stage: left as is)`);
            return line;
        }
        return line
            .replace(/(\S+\/)?package-lock\.json/g, (_, dir = '') => `${dir}bun.lock`)
            .replace(
                /\bnpm (?:ci|install) --omit=dev\b/g,
                'bun install --frozen-lockfile --production --ignore-scripts'
            )
            .replace(/\bnpm ci\b(?: --no-audit)?(?: --no-fund)?/g, 'bun install --frozen-lockfile --ignore-scripts')
            .replace(/\bnpm run\s/g, 'bun run ')
            .replace(/\bnode:node\b/g, (m) => (ownUser ? 'bun:bun' : m))
            .replace(/--chown=node\b/g, (m) => (ownUser ? '--chown=bun' : m))
            .replace(/^USER node\b/, (m) => (ownUser ? 'USER bun' : m))
            .replace(/^CMD \["node",/, 'CMD ["bun",');
    });
    const out = lines.join('\n');
    // What's left of npm or node in a converted stage
    let stage = false;
    out.split('\n').forEach((line, i) => {
        const from = /^FROM\s+(\S+)/i.exec(line);
        if (from) stage = from[1].startsWith('oven/bun') || from[1] === 'node:24-alpine';
        else if (
            stage &&
            !/^\s*#/.test(line) &&
            /\b(npm|npx)\b|\bnode\s/.test(line.replace(/\bnode:node\b|^USER node\b/g, ''))
        )
            notes.push(`line ${i + 1}: ${line.trim()} (npm or node left in a Bun stage)`);
    });
    return { text: out, notes };
}

/**
 * A GitHub workflow on Bun: each actions/setup-node step becomes oven-sh/setup-bun (the version
 * from package.json's packageManager), npm ci / run / test, npx and node -p their Bun forms. What
 * still names npm, node or a package-lock is reported.
 */
export function bunWorkflow(text) {
    const lines = text.split('\n');
    const out = [];
    const notes = [];
    for (let i = 0; i < lines.length; i++) {
        const m = /^(\s*)- uses: actions\/setup-node@\S+\s*$/.exec(lines[i]);
        if (!m) {
            out.push(lines[i]);
            continue;
        }
        const dash = m[1].length;
        const keyIndent = ' '.repeat(dash + 2);
        // The step's own lines: everything indented deeper than its dash
        const indent = (l) => /^\s*/.exec(l)[0].length;
        let j = i + 1;
        while (j < lines.length && (lines[j].trim() === '' || indent(lines[j]) > dash)) j++;
        // The YAML's own step: what `with:`'s first key is indented by
        const w = lines.slice(i + 1, j).findIndex((l) => l.trim() === 'with:');
        const child = w < 0 ? undefined : lines.slice(i + 2 + w, j).find((l) => l.trim());
        const unit = child ? Math.max(2, indent(child) - dash - 2) : 2;
        while (j > i + 1 && lines[j - 1].trim() === '') j--;
        out.push(
            `${m[1]}- uses: oven-sh/setup-bun@v2`,
            `${keyIndent}with:`,
            `${keyIndent}${' '.repeat(unit)}bun-version-file: package.json`
        );
        i = j - 1;
    }
    const text2 = out
        .join('\n')
        .replace(/\bnpm ci\b(?: --no-audit)?(?: --no-fund)?/g, 'bun install --frozen-lockfile')
        .replace(/\bnpm install\b/g, 'bun install')
        .replace(/\bnpm test\b/g, 'bun run test')
        .replace(/\bnpm run\b/g, 'bun run')
        .replace(/\bnpx\b/g, 'bunx --bun')
        .replace(/\bnode -p\b/g, 'bun -p');
    text2.split('\n').forEach((line, k) => {
        if (/\bnpm\b|\bnode\b(?!_modules)|package-lock/.test(line) && !/^\s*#/.test(line))
            notes.push(`line ${k + 1}: ${line.trim()}`);
    });
    return { text: text2, notes };
}

/** The ignores an app passed to the kit's ESLint config: `config({ ignores: ['a/**', …] })`. */
export function eslintIgnores(text) {
    const m = /ignores\s*:\s*\[([^\]]*)\]/.exec(text);
    return m ? [...m[1].matchAll(/'([^']+)'|"([^"]+)"/g)].map((x) => x[1] ?? x[2]) : [];
}

/** Anything in eslint.config.mjs beyond `config()` with ignores: reported for a person. */
export function eslintExtras(text) {
    const code = text
        .replace(/\/\/.*$/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
    const plain =
        /^import config from '@beedywool\/kit\/eslint'; export default config\((\{ ?ignores: \[[^\]]*\],? ?\})?\);$/;
    return plain.test(code) ? null : code;
}

// ---------------------------------------------------------------------------------------------
// Running

function run(cmd, cwd, { quiet = false } = {}) {
    const r = Bun.spawnSync(['sh', '-c', cmd], { cwd, stdout: 'pipe', stderr: 'pipe', env: process.env });
    const out = `${r.stdout.toString()}${r.stderr.toString()}`;
    if (!quiet)
        console.log(`  $ (${relative(process.cwd(), cwd) || '.'}) ${cmd}${r.exitCode ? `  [exit ${r.exitCode}]` : ''}`);
    return { ok: r.exitCode === 0, out };
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const writeJson = (f, v) => writeFileSync(f, JSON.stringify(v, null, 4) + '\n');

/** Inserts or replaces a key right after `after` (key order is how people read package.json). */
function withKey(obj, key, value, after) {
    if (key in obj) return { ...obj, [key]: value };
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        out[k] = v;
        if (k === after) out[key] = value;
    }
    if (!(key in out)) out[key] = value;
    return out;
}

/** Each package's scripts run their tools on Bun, never on a Node the machine happens to have. */
export const BUNFIG = `# Package scripts start their tools (vite, vue-tsc, oxlint...) on Bun, not on a Node the machine
# may have: the same runtime here, in CI and in the Docker build. bunx needs its own --bun.
[run]
bun = true
`;

function main(argv) {
    const args = { app: null, kit: KIT_PKG.version, tarball: null, checks: true };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--kit') args.kit = argv[++i];
        else if (a === '--kit-tarball') args.tarball = resolve(argv[++i]);
        else if (a === '--no-checks') args.checks = false;
        else if (!a.startsWith('-') && !args.app) args.app = resolve(a);
        else throw new Error(`Unknown argument: ${a}`);
    }
    if (!args.app) throw new Error('usage: bun tools/to-bun.mjs <app path> [--kit version] [--no-checks]');
    const app = args.app;
    const notes = [];
    const done = [];

    const dirty = run('git status --porcelain --untracked-files=no', app, { quiet: true });
    if (!dirty.ok) throw new Error(`${app}: not a git checkout`);
    if (dirty.out.trim()) throw new Error(`${app}: uncommitted changes, commit or stash them first`);
    const pkgs = ['.', 'web', 'server'].filter((d) => existsSync(join(app, d, 'package.json')));
    if (pkgs.some((d) => existsSync(join(app, d, 'bun.lock')))) throw new Error(`${app}: already has a bun.lock`);

    console.log(`== ${relative(process.cwd(), app)}: ${pkgs.join(', ')}`);
    // 1. As it is, installed by Bun (bun.lock is written from package-lock.json: the same versions)
    for (const d of pkgs) if (!run('bun install', join(app, d)).ok) throw new Error(`bun install failed in ${d}`);

    // 2. package.json files
    const release = kitUrl(args.kit);
    const url = args.tarball ? `file:${args.tarball}` : release;
    for (const d of pkgs) {
        const file = join(app, d, 'package.json');
        let p = readJson(file);
        const scripts = { ...(p.scripts ?? {}) };
        for (const [k, v] of Object.entries(scripts)) {
            if (d === '.' && k === 'lint') scripts[k] = 'oxlint';
            else if (d === '.' && k === 'lint:fix') scripts[k] = 'oxlint --fix';
            else if (d === '.' && k === 'format') scripts[k] = 'oxfmt';
            else if (d === '.' && k === 'format:check') scripts[k] = 'oxfmt --check';
            else if (k === 'test' && v.startsWith('node')) {
                const t = bunTestCommand(v);
                if (t) scripts[k] = t;
                else notes.push(`${d}/package.json "test": ${v} (not converted)`);
            } else if (d === 'server') scripts[k] = bunServerScript(v);
            else scripts[k] = bunScript(v);
        }
        p.scripts = scripts;
        const dev = { ...(p.devDependencies ?? {}) };
        if (d === '.') {
            for (const name of ESLINT_PACKAGES) delete dev[name];
            if (!existsSync(join(app, 'tsconfig.json'))) delete dev.typescript;
            dev.oxfmt = VERSIONS.oxfmt;
            dev.oxlint = VERSIONS.oxlint;
        }
        if (d === 'web' && dev.vite) dev.vite = VERSIONS.vite;
        if (d === 'server' && dev.typescript) dev.typescript = VERSIONS.serverTypescript;
        p.devDependencies = Object.fromEntries(Object.entries(dev).sort(([a], [b]) => a.localeCompare(b)));
        if (p.engines?.node) {
            const { node: _node, ...rest } = p.engines;
            p.engines = { ...rest, bun: '>=1.4' };
        }
        p = withKey(p, 'packageManager', BUN, 'type' in p ? 'type' : 'private');
        let text = JSON.stringify(p, null, 4) + '\n';
        const from = rewriteKitUrl(text, args.kit).from;
        text = text.replace(/"@beedywool\/kit": "[^"]+"/g, `"@beedywool/kit": "${url}"`);
        writeFileSync(file, text);
        writeFileSync(join(app, d, 'bunfig.toml'), BUNFIG);
        rmSync(join(app, d, 'package-lock.json'), { force: true });
        done.push(`${d}/package.json: scripts, tools, kit ${from[0] ?? '?'} -> ${args.kit}`);
    }

    // Lint and format configs
    const eslintFile = join(app, 'eslint.config.mjs');
    if (existsSync(eslintFile)) {
        const text = readFileSync(eslintFile, 'utf8');
        const extras = eslintExtras(text);
        if (extras)
            notes.push(`eslint.config.mjs had more than ignores (add the equivalent to .oxlintrc.json): ${extras}`);
        const lint = {
            $schema: './node_modules/oxlint/configuration_schema.json',
            extends: ['./node_modules/@beedywool/kit/config/oxlint.json'],
        };
        const ignores = eslintIgnores(text);
        if (ignores.length) lint.ignorePatterns = ignores;
        writeJson(join(app, '.oxlintrc.json'), lint);
        rmSync(eslintFile);
        done.push(`eslint.config.mjs -> .oxlintrc.json${ignores.length ? ` (ignores: ${ignores.join(', ')})` : ''}`);
    }
    const kitIgnores = new Set(readJson(join(KIT_ROOT, 'config/oxfmt.json')).ignorePatterns);
    const prettierIgnore = join(app, '.prettierignore');
    const extra = existsSync(prettierIgnore)
        ? readFileSync(prettierIgnore, 'utf8')
              .split('\n')
              .map((l) => l.trim())
              .filter((l) => l && !l.startsWith('#') && !kitIgnores.has(l))
        : [];
    const fmt = extra.length
        ? `// The kit's formatting rules (@beedywool/kit/oxfmt), and what this app keeps as it is.\nimport kit from '@beedywool/kit/oxfmt' with { type: 'json' };\n\nexport default { ...kit, ignorePatterns: [...kit.ignorePatterns, ${extra.map((e) => `'${e}'`).join(', ')}] };\n`
        : `// The kit's formatting rules (@beedywool/kit/oxfmt).\nexport { default } from '@beedywool/kit/oxfmt' with { type: 'json' };\n`;
    writeFileSync(join(app, 'oxfmt.config.ts'), fmt);
    for (const f of ['.prettierrc.json', '.prettierignore']) rmSync(join(app, f), { force: true });
    done.push(
        `.prettierrc.json, .prettierignore -> oxfmt.config.ts${extra.length ? ` (keeps ${extra.join(', ')})` : ''}`
    );
    const vscode = join(app, '.vscode/settings.json');
    if (existsSync(vscode) && readFileSync(vscode, 'utf8').includes('esbenp.prettier-vscode')) {
        writeFileSync(vscode, readFileSync(join(KIT_ROOT, '.vscode/settings.json'), 'utf8'));
        done.push('.vscode/settings.json: the Oxc extension');
    }

    // Every Dockerfile (the Launcher's relay has its own in server/)
    const dockerfiles = [...new Bun.Glob('**/{Dockerfile,Dockerfile.*,*.Dockerfile}').scanSync({ cwd: app })].filter(
        (f) => !/(^|\/)node_modules\//.test(f)
    );
    for (const f of dockerfiles) {
        const file = join(app, f);
        const before = readFileSync(file, 'utf8');
        const { text, notes: dn } = bunDockerfile(before);
        if (text !== before) {
            writeFileSync(file, text);
            done.push(`${f}: the node:24-alpine stages on Bun`);
        }
        for (const n of dn) notes.push(`${f} ${n}`);
    }

    // GitHub workflows
    const wfDir = join(app, '.github/workflows');
    if (existsSync(wfDir))
        for (const f of new Bun.Glob('*.{yml,yaml}').scanSync({ cwd: wfDir })) {
            const file = join(wfDir, f);
            const before = readFileSync(file, 'utf8');
            const { text, notes: wn } = bunWorkflow(before);
            if (text !== before) {
                writeFileSync(file, text);
                done.push(`.github/workflows/${f}: setup-bun, bun commands`);
            }
            for (const n of wn) notes.push(`.github/workflows/${f} ${n}`);
        }

    // The servers' own Node assumptions
    for (const d of ['server/src', 'server']) {
        const dir = join(app, d);
        if (!existsSync(dir)) continue;
        for (const f of new Bun.Glob(d === 'server' ? '*.{ts,mjs,js}' : '**/*.{ts,mjs,js}').scanSync({ cwd: dir })) {
            const text = readFileSync(join(dir, f), 'utf8');
            if (/process\.execPath/.test(text))
                notes.push(`${d}/${f}: process.execPath is Bun now (a child that must be Node: spawn 'node')`);
        }
    }

    // Docs: the commands
    // One pattern at a time: Bun's Glob doesn't take ** inside braces
    const md = ['*.md', 'docs/**/*.md', 'tools/**/*.md'].flatMap((g) => [...new Bun.Glob(g).scanSync({ cwd: app })]);
    const wording = [];
    for (const f of md) {
        const file = join(app, f);
        const before = readFileSync(file, 'utf8');
        const after = bunDocs(before);
        if (after !== before) writeFileSync(file, after);
        after.split('\n').forEach((l, i) => {
            if (/\b(ESLint|eslint|Prettier|prettier|Node 2\d)\b/.test(l)) wording.push(`${f}:${i + 1}`);
        });
    }
    if (wording.length) notes.push(`docs still name ESLint, Prettier or Node (wording, by hand): ${wording.join(' ')}`);

    // 3. Install, reformat, prove
    for (const d of pkgs) if (!run('bun install', join(app, d)).ok) throw new Error(`bun install failed in ${d}`);
    const proof = join(app, 'node_modules', '.format-proof.json');
    const snap = run(`bun ${join(KIT_ROOT, 'tools/format-proof.mjs')} snapshot . ${proof}`, app);
    if (!snap.ok) throw new Error(`format-proof snapshot failed:\n${snap.out}`);
    run('bun run format', app);
    const cmp = run(`bun ${join(KIT_ROOT, 'tools/format-proof.mjs')} compare . ${proof}`, app);
    if (!cmp.ok) {
        console.error(cmp.out);
        throw new Error('the reformat changed more than the layout: look at the files above before going on');
    }
    done.push('oxfmt: reformatted, the same compiled code (format-proof)');
    for (const line of cmp.out.split('\n')) if (/white-space: pre/.test(line)) notes.push(line.trim());

    // The release URL in place of the local tarball (the same bytes, so the same integrity)
    if (args.tarball) {
        for (const d of pkgs)
            for (const f of ['package.json', 'bun.lock']) {
                const file = join(app, d, f);
                const text = readFileSync(file, 'utf8');
                writeFileSync(file, text.replaceAll(`file:${args.tarball}`, release).replaceAll(args.tarball, release));
            }
        done.push(`kit installed from ${args.tarball}, written as ${release}`);
    }

    // 4. Checks
    const results = [];
    if (args.checks) {
        const has = (d, s) => pkgs.includes(d) && readJson(join(app, d, 'package.json')).scripts?.[s];
        const checks = [
            ['.', 'format:check'],
            ['.', 'lint'],
            ['web', 'build'],
            ['web', 'test'],
            ['server', 'check'],
            ['server', 'test'],
        ].filter(([d, s]) => has(d, s));
        for (const [d, s] of checks) {
            const r = run(`bun run ${s}`, join(app, d));
            results.push([`${d}: bun run ${s}`, r.ok ? 'ok' : 'FAILED']);
            if (!r.ok) notes.push(`${d}: bun run ${s} failed:\n${r.out.trim().split('\n').slice(-12).join('\n')}`);
        }
    }

    console.log('\nDone:');
    for (const d of done) console.log(`  - ${d}`);
    if (results.length) {
        console.log('\nChecks:');
        for (const [c, r] of results) console.log(`  ${r.padEnd(6)} ${c}`);
    }
    if (notes.length) {
        console.log('\nNeeds a hand:');
        for (const n of notes) console.log(`  - ${n.replace(/\n/g, '\n      ')}`);
    }
    console.log('\nNothing is committed: review with git diff, then commit.');
    return results.some(([, r]) => r !== 'ok') ? 1 : 0;
}

if (import.meta.main) {
    try {
        process.exit(main(process.argv.slice(2)));
    } catch (e) {
        console.error(`to-bun: ${e.message}`);
        process.exit(1);
    }
}
