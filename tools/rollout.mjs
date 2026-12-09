#!/usr/bin/env node
// One command after a kit release: brings every app in tools/apps.json onto that release, one app
// at a time. For each app: refuse a dirty tree or another branch, pull, point every listed
// package.json at the release tarball, install (lockfiles: bun install where the package has a
// bun.lock, npm install otherwise, so apps move to Bun one at a time), run the app's checks (each under a
// 3 GB memory cap, server tests with a temporary DATA_DIR), check server/data is unchanged, then
// commit "Kit <version>" and push. A failing app is reset to where it was and the reason recorded;
// a changed server/data stops the whole rollout.
//
//   bun tools/rollout.mjs                     latest GitHub release of the kit
//   bun tools/rollout.mjs 0.2.1               that version
//   --only a,b  --skip a,b                    app names from tools/apps.json
//   --dry-run                                 show what it would do, change nothing
//   --no-push                                 commit, don't push (and no panel step)
//   --panel                                   vps-admin-client: tag a new version and pin it in VPS-Admin
//
// The summary table is printed and written to rollout-logs/ (git ignores it), with every command's
// output.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KIT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------------------------
// Pure parts (tools/rollout.test.mjs)

/** The release tarball apps depend on. */
export function kitUrl(version, repo = 'beedywool-vibecoded/kit') {
    return `https://github.com/${repo}/releases/download/v${version}/beedywool-kit-${version}.tgz`;
}

const urlPattern = (repo) =>
    new RegExp(
        `https://github\\.com/${repo.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/releases/download/v([^/"\\s]+)/beedywool-kit-([^/"\\s]+)\\.tgz`,
        'g'
    );

/** Every kit version a package.json text points at, in order. */
export function kitVersionsOf(text, repo = 'beedywool-vibecoded/kit') {
    return [...text.matchAll(urlPattern(repo))].map((m) => m[2]);
}

/** Points every kit tarball URL in a package.json text at `version`; the rest is left byte for byte. */
export function rewriteKitUrl(text, version, repo = 'beedywool-vibecoded/kit') {
    const from = kitVersionsOf(text, repo);
    return { text: text.replace(urlPattern(repo), kitUrl(version, repo)), from, count: from.length };
}

/** The package manager of one package folder: Bun once it has a bun.lock, npm until then. */
export function managerOf(hasBunLock) {
    return hasBunLock
        ? { name: 'bun', install: 'bun install', lockfile: 'bun.lock' }
        : { name: 'npm', install: 'npm install --no-audit --no-fund', lockfile: 'package-lock.json' };
}

/**
 * A check from apps.json, run by the folder's package manager: apps.json keeps writing `npm run x`
 * and `npm test`, a Bun package runs `bun run x` and `bun run test` (`bun test` would be Bun's own
 * runner, not the package's script). Anything else is left as it is.
 */
export function checkFor(run, managerName) {
    if (managerName !== 'bun') return run;
    return run.replace(/^npm run /, 'bun run ').replace(/^npm test\b/, 'bun run test');
}

/** A package.json text with its own "version" set; the rest is left byte for byte. */
export function setVersion(text, version) {
    let done = false;
    const out = text.replace(/^(\s*"version"\s*:\s*")[^"]*(")/m, (_, a, b) => ((done = true), a + version + b));
    if (!done) throw new Error('package.json has no "version"');
    return out;
}

/** "v0.2.1" or "0.2.1" → "0.2.1"; anything else throws. */
export function normalizeVersion(v) {
    const m = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(String(v).trim());
    if (!m) throw new Error(`Not a version: ${v}`);
    return m[1];
}

function checkList(checks, where) {
    if (!Array.isArray(checks)) throw new Error(`${where}: checks must be a list`);
    return checks.map((c, i) => {
        if (!c || typeof c.dir !== 'string' || typeof c.run !== 'string' || !c.run.trim())
            throw new Error(`${where}: check ${i + 1} needs "dir" and "run"`);
        return { dir: c.dir, run: c.run };
    });
}

/**
 * Reads tools/apps.json (text) into a checked list. Paths are resolved against `baseDir` (the
 * kit's root). Throws with the app and field on anything missing or repeated.
 */
export function parseApps(text, baseDir) {
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.apps)) throw new Error('apps.json: "apps" must be a list');
    const seen = new Set();
    const apps = data.apps.map((a, i) => {
        const where = `apps.json: app ${a?.name ?? i + 1}`;
        for (const field of ['name', 'path', 'repo', 'branch'])
            if (typeof a?.[field] !== 'string' || !a[field]) throw new Error(`${where}: "${field}" is required`);
        if (seen.has(a.name)) throw new Error(`${where}: name used twice`);
        seen.add(a.name);
        if (!Array.isArray(a.packages) || !a.packages.length || a.packages.some((p) => typeof p !== 'string'))
            throw new Error(`${where}: "packages" must list the folders whose package.json carries the kit`);
        const app = {
            name: a.name,
            path: resolve(baseDir, a.path),
            repo: a.repo,
            branch: a.branch,
            packages: a.packages,
            checks: checkList(a.checks ?? [], where),
        };
        if (a.panel) {
            const p = a.panel;
            for (const field of ['name', 'path', 'repo', 'branch', 'pin', 'build'])
                if (typeof p[field] !== 'string' || !p[field])
                    throw new Error(`${where}: panel "${field}" is required`);
            app.panel = { ...p, path: resolve(baseDir, p.path), checks: checkList(p.checks ?? [], `${where} panel`) };
        }
        return app;
    });
    return { kitRepo: data.kitRepo ?? 'beedywool-vibecoded/kit', memoryMax: data.memoryMax ?? '3G', apps };
}

/** Command-line flags; unknown flags throw. */
export function parseArgs(argv) {
    const opts = { version: null, only: null, skip: [], dryRun: false, push: true, panel: false };
    const list = (v) =>
        String(v ?? '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const value = () => {
            if (a.includes('=')) return a.slice(a.indexOf('=') + 1);
            if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
            return argv[++i];
        };
        if (a === '--dry-run') opts.dryRun = true;
        else if (a === '--no-push') opts.push = false;
        else if (a === '--panel') opts.panel = true;
        else if (a.startsWith('--only')) opts.only = list(value());
        else if (a.startsWith('--skip')) opts.skip = list(value());
        else if (a === '-h' || a === '--help') opts.help = true;
        else if (!a.startsWith('-') && !opts.version) opts.version = normalizeVersion(a);
        else throw new Error(`Unknown argument: ${a}`);
    }
    return opts;
}

/** The apps to run, in apps.json order; an unknown name in --only or --skip throws. */
export function selectApps(apps, { only, skip }) {
    const names = new Set(apps.map((a) => a.name));
    for (const n of [...(only ?? []), ...skip]) if (!names.has(n)) throw new Error(`No app named ${n} in apps.json`);
    return apps.filter((a) => (!only || only.includes(a.name)) && !skip.includes(a.name));
}

/** A plain-text table. */
export function table(rows, head) {
    const all = [head, ...rows].map((r) => r.map((c) => String(c ?? '')));
    const widths = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
    const line = (r) =>
        r
            .map((c, i) => c.padEnd(widths[i]))
            .join('  ')
            .trimEnd();
    return [line(all[0]), widths.map((w) => '-'.repeat(w)).join('  '), ...all.slice(1).map(line)].join('\n');
}

// ---------------------------------------------------------------------------------------------
// Running

class StopRollout extends Error {}

let logText = '';
function log(msg = '') {
    console.log(msg);
    logText += msg + '\n';
}

function sh(cmd, args, cwd, { env, capture = true } = {}) {
    const r = spawnSync(cmd, args, {
        cwd,
        env: { ...process.env, ...env },
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
    return { ok: r.status === 0, status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`, error: r.error };
}

function git(cwd, ...args) {
    const r = sh('git', args, cwd);
    if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.out.trim() || r.error}`);
    return r.out.trim();
}

/** Changed tracked files: index and work-tree status letters (git status --porcelain), and the path. */
function trackedChanges(cwd) {
    const r = sh('git', ['status', '--porcelain', '--untracked-files=no'], cwd);
    if (!r.ok) throw new Error(`git status: ${r.out.trim()}`);
    return r.out
        .split('\n')
        .filter(Boolean)
        .map((l) => ({ index: l[0], work: l[1], path: l.slice(3) }));
}

let memoryMax = '3G';
/** A heavy command: one at a time, under a memory cap, its output kept for the log. */
function heavy(run, cwd, env) {
    log(`    $ (${relative(process.cwd(), cwd) || '.'}) ${run}`);
    const r = sh(
        'systemd-run',
        ['--user', '--scope', '--quiet', '-p', `MemoryMax=${memoryMax}`, '--', 'sh', '-c', run],
        cwd,
        { env }
    );
    logText += r.out.replace(/^/gm, '      | ') + '\n';
    if (!r.ok) {
        const tail = r.out.trim().split('\n').slice(-15).join('\n');
        console.log(tail.replace(/^/gm, '      | '));
    }
    return r;
}

/** sha256 of every file under a folder, by relative path; null when it doesn't exist. */
function checksums(dir) {
    if (!existsSync(dir)) return null;
    const sums = {};
    const walk = (d) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = join(d, e.name);
            if (e.isDirectory()) walk(p);
            else if (e.isFile()) sums[relative(dir, p)] = createHash('sha256').update(readFileSync(p)).digest('hex');
        }
    };
    walk(dir);
    return sums;
}

function diffSums(a, b) {
    const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
    return [...keys].filter((k) => a?.[k] !== b?.[k]);
}

async function latestVersion(repo) {
    const gh = sh('gh', ['release', 'view', '--repo', repo, '--json', 'tagName', '-q', '.tagName'], KIT_ROOT);
    if (gh.ok && gh.out.trim()) return normalizeVersion(gh.out.trim());
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'kit-rollout' },
    });
    if (!res.ok) throw new Error(`Can't read the latest release of ${repo}: HTTP ${res.status}`);
    return normalizeVersion((await res.json()).tag_name);
}

function treeState(app, { untracked = true } = {}) {
    if (!existsSync(join(app.path, '.git'))) return `not a git checkout: ${app.path}`;
    const branch = git(app.path, 'branch', '--show-current');
    if (branch !== app.branch) return `on branch ${branch || '(detached)'}, not ${app.branch}`;
    const dirty = git(app.path, 'status', '--porcelain', ...(untracked ? [] : ['--untracked-files=no']));
    if (dirty) return `working tree not clean (${dirty.split('\n').length} paths)`;
    return null;
}

function readPackages(app, repo) {
    return app.packages.map((dir) => {
        const file = join(app.path, dir, 'package.json');
        const text = existsSync(file) ? readFileSync(file, 'utf8') : null;
        const pm = managerOf(existsSync(join(app.path, dir, 'bun.lock')));
        return { dir, file, text, pm, versions: text ? kitVersionsOf(text, repo) : [] };
    });
}

/** The package manager of the folder a check runs in (one not listed in packages: its own lockfile). */
const managerIn = (pkgs, dir) => pkgs.find((p) => p.dir === dir)?.pm.name ?? 'npm';

const versionLabel = (pkgs) => [...new Set(pkgs.flatMap((p) => p.versions))].join('/') || '-';

/** Brings one app onto the kit version. Returns a summary row. */
function rollApp(app, version, cfg, opts) {
    const row = { app: app.name, old: '?', new: version, result: '', reason: '' };
    log(`\n== ${app.name} (${app.path})`);
    const refuse = treeState(app);
    if (refuse) return { ...row, result: 'refused', reason: refuse };

    if (opts.dryRun) {
        const pkgs = readPackages(app, cfg.kitRepo);
        row.old = versionLabel(pkgs);
        const missing = pkgs.filter((p) => !p.versions.length).map((p) => p.dir);
        if (missing.length) return { ...row, result: 'would fail', reason: `no kit URL in ${missing.join(', ')}` };
        if (pkgs.every((p) => p.versions.every((v) => v === version)))
            return { ...row, result: 'would skip', reason: 'already on it (as of the local checkout)' };
        log(`    would: git pull --ff-only origin ${app.branch}`);
        for (const p of pkgs) log(`    would: ${join(p.dir, 'package.json')} ${p.versions.join(', ')} -> ${version}`);
        for (const p of pkgs) log(`    would: (${p.dir}) ${p.pm.install}`);
        for (const c of app.checks) log(`    would: (${c.dir}) ${checkFor(c.run, managerIn(pkgs, c.dir))}`);
        log(`    would: commit "Kit ${version}"${opts.push ? `, push origin ${app.branch}` : ''}`);
        return { ...row, result: 'would update', reason: '' };
    }

    const before = git(app.path, 'rev-parse', 'HEAD');
    const pull = sh('git', ['pull', '--ff-only', 'origin', app.branch], app.path);
    if (!pull.ok) return { ...row, result: 'refused', reason: `git pull failed: ${pull.out.trim().split('\n').pop()}` };
    const pkgs = readPackages(app, cfg.kitRepo);
    row.old = versionLabel(pkgs);
    const missing = pkgs.filter((p) => !p.versions.length).map((p) => p.dir);
    if (missing.length) return { ...row, result: 'failed', reason: `no kit URL in ${missing.join(', ')}` };
    if (pkgs.every((p) => p.versions.every((v) => v === version)))
        return { ...row, result: 'current', reason: 'already on it' };

    const dataDir = join(app.path, 'server', 'data');
    const dataBefore = checksums(dataDir);
    if (dataBefore) {
        // The owner's data, copied outside the repo before anything runs (the last copy per app)
        const backup = join(homedir(), '.cache', 'kit-rollout', 'data-backup', app.name);
        rmSync(backup, { recursive: true, force: true });
        mkdirSync(dirname(backup), { recursive: true });
        cpSync(dataDir, backup, { recursive: true });
        log(`    server/data backed up to ${backup}`);
    }
    const checkData = (step) => {
        const changed = diffSums(dataBefore, checksums(dataDir));
        if (changed.length)
            throw new StopRollout(`${app.name}: server/data changed after ${step}: ${changed.slice(0, 5).join(', ')}`);
    };

    const restore = (reason) => {
        git(app.path, 'reset', '--hard', before);
        for (const p of pkgs) heavy(p.pm.install, join(app.path, p.dir));
        return { ...row, result: 'failed', reason };
    };

    try {
        for (const p of pkgs) writeFileSync(p.file, rewriteKitUrl(p.text, version, cfg.kitRepo).text);
        for (const p of pkgs) {
            if (!heavy(p.pm.install, join(app.path, p.dir)).ok)
                return restore(`${p.pm.name} install failed in ${p.dir}`);
        }
        const tmpRoot = mkdtempSync(join(tmpdir(), `kit-rollout-${app.name}-`));
        try {
            for (const c of app.checks) {
                const env = c.dir === 'server' ? { DATA_DIR: mkdtempSync(join(tmpRoot, 'data-')) } : {};
                const r = heavy(checkFor(c.run, managerIn(pkgs, c.dir)), join(app.path, c.dir), env);
                checkData(`${c.dir}: ${c.run}`);
                if (!r.ok) return restore(`${c.dir}: ${c.run} failed`);
            }
        } finally {
            rmSync(tmpRoot, { recursive: true, force: true });
        }
        checkData('the checks');

        const files = pkgs.flatMap((p) => [join(p.dir, 'package.json'), join(p.dir, p.pm.lockfile)]);
        const changed = files.filter((f) => existsSync(join(app.path, f)));
        git(app.path, 'add', '--', ...changed);
        // Staged and nothing else: the checks must not have changed a tracked file
        const others = trackedChanges(app.path).filter((c) => c.work !== ' ');
        if (others.length) return restore(`the checks changed tracked files: ${others.map((c) => c.path).join(', ')}`);
        git(app.path, 'commit', '-q', '-m', `Kit ${version}`);
        if (opts.push) {
            const push = sh('git', ['push', '-q', 'origin', app.branch], app.path);
            if (!push.ok) return { ...row, result: 'committed', reason: `push failed: ${push.out.trim()}` };
            return { ...row, result: 'updated', reason: '', pushed: true };
        }
        return { ...row, result: 'committed', reason: 'not pushed (--no-push)' };
    } catch (err) {
        if (err instanceof StopRollout) {
            git(app.path, 'reset', '--hard', before);
            throw err;
        }
        return restore(String(err.message ?? err));
    }
}

function nextPatch(v) {
    const [a, b, c] = v.split('-')[0].split('.').map(Number);
    return `${a}.${b}.${c + 1}`;
}

/** vps-admin-client → a new tag → VPS-Admin's web/panel.pin. Never tags or releases VPS-Admin. */
function rollPanel(client, version, cfg, opts) {
    const panel = client.panel;
    const pinFile = join(panel.path, panel.pin);
    const field = (text, k) => new RegExp(`^${k}=(.*)$`, 'm').exec(text)?.[1]?.trim();
    const row = { app: `${panel.name} (panel)`, old: '?', new: '?', result: '', reason: '' };
    log(`\n== ${panel.name}: panel from ${client.name}`);
    const refuse = treeState(panel, { untracked: false }) ?? treeState(client);
    if (refuse) return { ...row, result: 'refused', reason: refuse };
    const pinText = readFileSync(pinFile, 'utf8');
    row.old = field(pinText, 'tag');

    // The kit version inside the pinned panel: nothing to do when it is already the target
    const pinnedCommit = field(pinText, 'commit');
    sh('git', ['fetch', '-q', '--tags', 'origin'], client.path);
    const pinnedPkg = sh('git', ['show', `${pinnedCommit}:web/package.json`], client.path);
    if (pinnedPkg.ok && kitVersionsOf(pinnedPkg.out, cfg.kitRepo).every((v) => v === version)) {
        return { ...row, new: row.old, result: 'current', reason: `pinned panel is on kit ${version}` };
    }
    const clientKit = kitVersionsOf(readFileSync(join(client.path, 'web', 'package.json'), 'utf8'), cfg.kitRepo);
    const clientOn = clientKit.length && clientKit.every((v) => v === version);
    // In a dry run the client's "Kit" commit doesn't exist yet: it would get a new tag
    if (!clientOn && !opts.dryRun)
        return { ...row, result: 'skipped', reason: `${client.name} is not on kit ${version}` };

    const exact = clientOn
        ? sh('git', ['describe', '--tags', '--exact-match', 'HEAD'], client.path)
        : { ok: false, out: '' };
    const webPkg = JSON.parse(readFileSync(join(client.path, 'web', 'package.json'), 'utf8'));
    const tag = exact.ok ? exact.out.trim() : `v${nextPatch(webPkg.version)}`;
    row.new = tag;
    if (opts.dryRun) {
        if (!exact.ok)
            log(`    would: ${client.name} web version ${webPkg.version} -> ${tag.slice(1)}, commit, tag ${tag}, push`);
        log(`    would: (${panel.name}) ${panel.build.replace('{tag}', tag)}`);
        for (const c of panel.checks) log(`    would: (${panel.name}/${c.dir}) ${c.run}`);
        log(`    would: commit ${panel.pin} and push origin ${panel.branch} (no tag, no release)`);
        return { ...row, result: 'would update' };
    }
    if (!opts.push) return { ...row, result: 'skipped', reason: '--no-push: the tag must be on GitHub' };

    if (!exact.ok) {
        const clientWeb = join(client.path, 'web');
        const pm = managerOf(existsSync(join(clientWeb, 'bun.lock')));
        // Bun: the version line alone (bun pm version would rewrite the whole file at 2 spaces);
        // bun.lock doesn't record the package's own version. npm: npm version (package-lock too).
        if (pm.name === 'bun') {
            const file = join(clientWeb, 'package.json');
            writeFileSync(file, setVersion(readFileSync(file, 'utf8'), tag.slice(1)));
        } else {
            const v = sh('npm', ['version', tag.slice(1), '--no-git-tag-version'], clientWeb);
            if (!v.ok) return { ...row, result: 'failed', reason: `npm version failed: ${v.out.trim()}` };
        }
        git(
            client.path,
            'add',
            ...['web/package.json', `web/${pm.lockfile}`].filter((f) => existsSync(join(client.path, f)))
        );
        git(client.path, 'commit', '-q', '-m', `${tag}: panel on kit ${version}`);
        git(client.path, 'tag', tag);
        const push = sh('git', ['push', '-q', 'origin', client.branch, tag], client.path);
        if (!push.ok) return { ...row, result: 'failed', reason: `${client.name} push failed: ${push.out.trim()}` };
        log(`    ${client.name} ${tag} tagged and pushed`);
    }

    const before = git(panel.path, 'rev-parse', 'HEAD');
    const pull = sh('git', ['pull', '--ff-only', 'origin', panel.branch], panel.path);
    if (!pull.ok) return { ...row, result: 'failed', reason: `git pull failed in ${panel.name}` };
    const restore = (reason) => {
        git(panel.path, 'reset', '--hard', before);
        return { ...row, result: 'failed', reason: `${reason} (${client.name} ${tag} stays tagged)` };
    };
    if (!heavy(panel.build.replace('{tag}', tag), panel.path).ok) return restore('panel build failed');
    for (const c of panel.checks) {
        if (!heavy(c.run, join(panel.path, c.dir)).ok) return restore(`${c.dir}: ${c.run} failed`);
    }
    const changed = trackedChanges(panel.path);
    if (changed.some((c) => c.path !== panel.pin))
        return restore(`unexpected changes: ${changed.map((c) => c.path).join(', ')}`);
    git(panel.path, 'add', panel.pin);
    git(panel.path, 'commit', '-q', '-m', `Panel: pin ${client.name} ${tag} (kit ${version})`);
    const push = sh('git', ['push', '-q', 'origin', panel.branch], panel.path);
    if (!push.ok) return { ...row, result: 'committed', reason: `push failed: ${push.out.trim()}` };
    return { ...row, result: 'updated' };
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
        console.log(
            readFileSync(fileURLToPath(import.meta.url), 'utf8')
                .split('\nimport ')[0]
                .replace(/^#!.*\n/, '')
        );
        return 0;
    }
    const cfg = parseApps(readFileSync(join(KIT_ROOT, 'tools', 'apps.json'), 'utf8'), KIT_ROOT);
    memoryMax = cfg.memoryMax;
    const apps = selectApps(cfg.apps, opts);
    const version = opts.version ?? (await latestVersion(cfg.kitRepo));
    const head = await fetch(kitUrl(version, cfg.kitRepo), { method: 'HEAD', redirect: 'follow' });
    if (!head.ok)
        throw new Error(`No release tarball for ${version}: ${kitUrl(version, cfg.kitRepo)} (${head.status})`);

    const started = new Date();
    log(`Kit rollout to ${version}${opts.dryRun ? ' (dry run)' : ''}: ${apps.map((a) => a.name).join(', ')}`);
    const rows = [];
    let stopped = null;
    for (const app of apps) {
        try {
            const row = rollApp(app, version, cfg, opts);
            rows.push(row);
            log(`    -> ${row.result}${row.reason ? `: ${row.reason}` : ''}`);
            const clientOk = ['updated', 'current', 'would update', 'would skip'].includes(row.result);
            if (app.panel && opts.panel && clientOk) {
                const p = rollPanel(app, version, cfg, opts);
                rows.push(p);
                log(`    -> ${p.result}${p.reason ? `: ${p.reason}` : ''}`);
            }
        } catch (err) {
            if (!(err instanceof StopRollout)) throw err;
            stopped = err.message;
            rows.push({ app: app.name, old: '?', new: version, result: 'STOPPED', reason: err.message });
            break;
        }
    }

    const summary = table(
        rows.map((r) => [r.app, r.old, r.new, r.result, r.reason]),
        ['app', 'old', 'new', 'result', 'reason']
    );
    log(`\n${summary}`);
    if (stopped) log(`\nSTOPPED: ${stopped}\nThe app was reset; check its server/data against the backup.`);
    const dir = join(KIT_ROOT, 'rollout-logs');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${started.toISOString().replace(/[:.]/g, '-')}${opts.dryRun ? '-dry' : ''}.log`);
    writeFileSync(file, logText);
    console.log(`\nLog: ${file}`);
    if (stopped) return 2;
    return rows.some((r) => ['failed', 'refused', 'would fail'].includes(r.result)) ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().then(
        (code) => process.exit(code),
        (err) => {
            console.error(err.message ?? err);
            process.exit(1);
        }
    );
}
