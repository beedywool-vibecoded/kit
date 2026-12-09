import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    bunDockerfile,
    bunDocs,
    bunScript,
    bunServerScript,
    bunTestCommand,
    bunWorkflow,
    eslintExtras,
    eslintIgnores,
} from './to-bun.mjs';

test('bunTestCommand: the apps’ node --test lines, as written in their package.json', () => {
    assert.equal(bunTestCommand("node --test 'test/*.test.ts'"), 'bun test --parallel ./test');
    assert.equal(
        bunTestCommand("node --import @beedywool/kit/tools/node-test-hooks.mjs --test 'src/lib/*.test.ts'"),
        'bun test --parallel ./src/lib'
    );
    assert.equal(
        bunTestCommand(
            "node --import @beedywool/kit/tools/node-test-hooks.mjs --test 'src/*.test.ts' 'src/lib/**/*.test.ts'"
        ),
        'bun test --parallel ./src'
    );
    assert.equal(
        bunTestCommand(
            "node --import ./test/setup.ts --import @beedywool/kit/tools/node-test-hooks.mjs --test 'test/*.test.ts'"
        ),
        'bun test --parallel --preload ./test/setup.ts ./test'
    );
    assert.equal(bunTestCommand("node --test 'src/**/*.test.ts'"), 'bun test --parallel ./src');
    assert.equal(bunTestCommand("node --test 'test/*.test.mjs'"), 'bun test --parallel ./test');
    // Not a node --test line, or flags this can't translate: left for a person
    assert.equal(bunTestCommand('vitest run'), null);
    assert.equal(bunTestCommand("node --experimental-test-coverage --test 'test/*.test.ts'"), null);
});

test('bunScript and bunServerScript: node and npx become bun and bunx, nothing else moves', () => {
    assert.equal(
        bunScript('vue-tsc --noEmit && vite build && node scripts/manifest-template.mjs'),
        'vue-tsc --noEmit && vite build && bun scripts/manifest-template.mjs'
    );
    assert.equal(
        bunScript('ICON_NAMES="$(node -p "Object.keys(require(\'./x.json\')).join(\' \')")" sh build-icons.sh'),
        'ICON_NAMES="$(bun -p "Object.keys(require(\'./x.json\')).join(\' \')")" sh build-icons.sh'
    );
    assert.equal(
        bunScript('node node_modules/@beedywool/kit/tools/jumpscan.mjs'),
        'bun node_modules/@beedywool/kit/tools/jumpscan.mjs'
    );
    assert.equal(
        bunScript('sh node_modules/@beedywool/kit/tools/build-icons.sh'),
        'sh node_modules/@beedywool/kit/tools/build-icons.sh'
    );
    assert.equal(bunScript('vite --mode panel'), 'vite --mode panel');
    assert.equal(
        bunServerScript('node --watch --env-file-if-exists=../.env src/index.ts'),
        'bun --watch --env-file=../.env src/index.ts'
    );
    assert.equal(bunServerScript('node src/index.ts'), 'bun src/index.ts');
    assert.equal(bunServerScript('node server.mjs'), 'bun server.mjs');
    assert.equal(bunServerScript('tsc --noEmit'), 'tsc --noEmit');
});

test('bunDocs: commands in Markdown', () => {
    assert.equal(
        bunDocs('Run `npm install`, then `npm run dev` and `npm test`; CI: npm ci. node --test, npx playwright.'),
        'Run `bun install`, then `bun run dev` and `bun run test`; CI: bun install --frozen-lockfile. bun test, bunx --bun playwright.'
    );
    assert.equal(bunDocs('the lockfiles (package-lock.json)'), 'the lockfiles (bun.lock)');
});

const TEMPLATE = `# Step 1: build the PWA
FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Step 2: the Express server (TypeScript run directly by Node 24) + the built PWA
FROM node:24-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm install --omit=dev
COPY server/src ./server/src
COPY --from=web /web/dist ./web/dist
RUN chmod -R a+rX /app && mkdir -p /data && chown node:node /data
USER node
CMD ["node", "server/src/index.ts"]
`;

test("bunDockerfile: the template's Dockerfile, line by line", () => {
    const { text, notes } = bunDockerfile(TEMPLATE);
    assert.deepEqual(notes, []);
    assert.equal(
        text,
        `# Step 1: build the PWA
FROM oven/bun:1.4-alpine AS web
WORKDIR /web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY web/ ./
RUN bun run build

# Step 2: the Express server (TypeScript run directly by Bun) + the built PWA
FROM oven/bun:1.4-alpine
WORKDIR /app
COPY server/package.json server/bun.lock ./server/
RUN cd server && bun install --frozen-lockfile --production --ignore-scripts
COPY server/src ./server/src
COPY --from=web /web/dist ./web/dist
RUN chmod -R a+rX /app && mkdir -p /data && chown bun:bun /data
USER bun
CMD ["bun", "server/src/index.ts"]
`
    );
});

test('bunDockerfile: other Node images and stages are left as they are, and reported', () => {
    const { text, notes } = bunDockerfile(`FROM node:24-alpine3.24 AS pot
RUN npm ci --no-audit --no-fund && npx tsc
FROM node:24-bookworm-slim AS node
FROM ubuntu:24.04
COPY --from=node /usr/local/bin/node /usr/local/bin/node
FROM caddy:2-alpine
COPY --from=web /web/dist /srv
`);
    assert.match(text, /^FROM node:24-alpine3\.24 AS pot\nRUN npm ci --no-audit --no-fund && npx tsc\n/);
    assert.equal(notes.length, 4);
    assert.match(notes[0], /line 1: FROM node:24-alpine3\.24 AS pot/);
    assert.match(notes[1], /line 2: RUN npm ci/);
    assert.match(notes[2], /line 3: FROM node:24-bookworm-slim/);
    assert.match(notes[3], /line 5: COPY --from=node/);
});

test('eslintIgnores and eslintExtras read an app’s eslint.config.mjs', () => {
    const plain = "import config from '@beedywool/kit/eslint';\n\nexport default config();\n";
    const ignores =
        "// comment\nimport config from '@beedywool/kit/eslint';\n\nexport default config({ ignores: ['android/**', 'screenshots/**'] });\n";
    const more = `import config from '@beedywool/kit/eslint';
export default [...config(), { files: ['server/server.mjs'], rules: { 'no-useless-escape': 'off' } }];
`;
    assert.deepEqual(eslintIgnores(plain), []);
    assert.deepEqual(eslintIgnores(ignores), ['android/**', 'screenshots/**']);
    assert.equal(eslintExtras(plain), null);
    assert.equal(eslintExtras(ignores), null);
    assert.match(eslintExtras(more), /no-useless-escape/);
    assert.match(
        eslintExtras("import config from '@beedywool/kit/eslint';\nexport default config({ vueComponents: ['T'] });"),
        /vueComponents/
    );
});

test('bunWorkflow: setup-node steps become setup-bun, npm commands Bun ones', () => {
    const before = `jobs:
  web:
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: |
              server/package-lock.json
              web/package-lock.json

      - run: npm ci --no-audit --no-fund
      # comment about npm
      - run: npm run build && npm test && npx cap sync android
      - name: Tag
        run: test "v$(node -p "require('./web/package.json').version")" = "$GITHUB_REF_NAME"
`;
    const { text, notes } = bunWorkflow(before);
    assert.equal(
        text,
        `jobs:
  web:
    steps:
      - uses: actions/checkout@v5
      - uses: oven-sh/setup-bun@v2
        with:
          bun-version-file: package.json

      - run: bun install --frozen-lockfile
      # comment about npm
      - run: bun run build && bun run test && bunx --bun cap sync android
      - name: Tag
        run: test "v$(bun -p "require('./web/package.json').version")" = "$GITHUB_REF_NAME"
`
    );
    assert.deepEqual(notes, []);
    const four = bunWorkflow(`            - uses: actions/setup-node@v5
              with:
                  node-version: 24
            - run: node tools/x.mjs`);
    assert.equal(
        four.text,
        `            - uses: oven-sh/setup-bun@v2
              with:
                  bun-version-file: package.json
            - run: node tools/x.mjs`
    );
    assert.equal(four.notes.length, 1);
});

test('bunDockerfile: a stage with system packages keeps node:24-alpine and copies Bun in', () => {
    const { text, notes } = bunDockerfile(`FROM node:24-alpine AS web
RUN npm ci
FROM node:24-alpine
RUN apk add --no-cache ffmpeg
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
RUN mkdir -p /data && chown node:node /data
USER node
CMD ["node", "server/src/index.ts"]`);
    assert.equal(
        text,
        `FROM oven/bun:1.4-alpine AS web
RUN bun install --frozen-lockfile --ignore-scripts
FROM node:24-alpine
# Bun's binary on node's own Alpine (the system packages below stay the same)
COPY --from=oven/bun:1.4-alpine /usr/local/bin/bun /usr/local/bin/bun
RUN apk add --no-cache ffmpeg
COPY server/package.json server/bun.lock ./server/
RUN cd server && bun install --frozen-lockfile --production --ignore-scripts
RUN mkdir -p /data && chown node:node /data
USER node
CMD ["bun", "server/src/index.ts"]`
    );
    assert.deepEqual(notes, []);
});
