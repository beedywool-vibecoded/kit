#!/usr/bin/env bun
// Proof that a reformat (oxfmt) changed only the layout of the code, not what it does or shows:
// every file is reduced to what the browser or the runtime gets, before and after, and compared.
//   .vue          the render function Vue's compiler makes of the template (whitespace between
//                 elements included: a space that appears or vanishes is a visible change), the
//                 script as Bun's transpiler prints it, the styles with whitespace collapsed
//   .ts .js .mjs  the code as Bun's transpiler prints it (quotes, commas, line breaks are gone)
//   .json         the parsed value
//   .css          the rules with whitespace collapsed
// Markdown and other files are not code: not compared.
//
//   bun tools/format-proof.mjs snapshot <dir> <file.json>   before the reformat
//   bun tools/format-proof.mjs compare <dir> <file.json>    after: lists every file whose output changed
//
// Vue's compiler comes from <dir>/web or <dir>/demo (the app's own Vue), else <dir>.
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.git|server\/data)(\/|$)/;
const CODE = /\.(vue|ts|mts|js|mjs|cjs|json|css)$/;

/** Bun's Glob, not the shell: every code file under dir, minus what's built or vendored. */
function files(dir) {
    return [...new Bun.Glob('**/*').scanSync({ cwd: dir, dot: false })]
        .filter((f) => CODE.test(f) && !SKIP.test(f) && !f.endsWith('.min.js'))
        .sort();
}

function vueCompiler(dir) {
    for (const sub of ['web', 'demo', '.']) {
        const pkg = join(dir, sub, 'package.json');
        if (!existsSync(pkg)) continue;
        try {
            return createRequire(pkg)('vue/compiler-sfc');
        } catch {
            /* not in this one */
        }
    }
    return null;
}

const ts = new Bun.Transpiler({ loader: 'ts', minifyWhitespace: true, trimUnusedImports: false });
const js = (code, loader = 'ts') =>
    (loader === 'ts' ? ts : new Bun.Transpiler({ loader, minifyWhitespace: true })).transformSync(code);
const css = (code) =>
    code
        .replace(/\s+/g, ' ')
        .replace(/\s*([{};:,>])\s*/g, '$1')
        .trim();

function reduce(file, text, sfc) {
    if (file.endsWith('.json')) return JSON.stringify(JSON.parse(text));
    if (file.endsWith('.css')) return css(text);
    if (file.endsWith('.vue')) {
        if (!sfc) throw new Error('Vue compiler not found (install the app first)');
        const { descriptor, errors } = sfc.parse(text, { filename: file });
        if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
        const id = 'x';
        const out = [];
        if (descriptor.scriptSetup || descriptor.script) {
            const script = sfc.compileScript(descriptor, { id, inlineTemplate: false });
            out.push('script:' + js(script.content));
        }
        if (descriptor.template) {
            const t = sfc.compileTemplate({
                source: descriptor.template.content,
                filename: file,
                id,
                compilerOptions: { mode: 'module' },
            });
            out.push('template:' + t.code);
        }
        for (const s of descriptor.styles) out.push(`style${s.scoped ? ' scoped' : ''}:` + css(s.content));
        return out.join('\n');
    }
    const loader = /\.(ts|mts)$/.test(file) ? 'ts' : 'js';
    return js(text, loader);
}

function snapshot(dir) {
    const sfc = vueCompiler(dir);
    const out = {};
    for (const f of files(dir)) {
        try {
            out[f] = reduce(f, readFileSync(join(dir, f), 'utf8'), sfc);
        } catch (e) {
            out[f] = `unreadable: ${e.message}`;
        }
    }
    return out;
}

const [cmd, dirArg, fileArg] = process.argv.slice(2);
if (!['snapshot', 'compare'].includes(cmd) || !dirArg || !fileArg) {
    console.error('usage: bun tools/format-proof.mjs snapshot|compare <dir> <file.json>');
    process.exit(64);
}
const dir = join(process.cwd(), dirArg);
const now = snapshot(dir);
if (cmd === 'snapshot') {
    writeFileSync(fileArg, JSON.stringify(now));
    console.log(`format-proof: ${Object.keys(now).length} files reduced (${relative(process.cwd(), fileArg)})`);
} else {
    const before = JSON.parse(readFileSync(fileArg, 'utf8'));
    const changed = Object.keys(before).filter((f) => f in now && before[f] !== now[f]);
    if (changed.length) {
        console.error(`format-proof: ${changed.length} file(s) changed more than their layout:`);
        for (const f of changed) console.error(`  ${f}`);
        process.exit(1);
    }
    console.log(`format-proof: ${Object.keys(before).length} files, the same code after the reformat`);
}
