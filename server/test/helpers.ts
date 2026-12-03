// The kit's tests start the fixture app (test/app): an app's own test/helpers.ts is the same line
// with its src/index.ts.
import { startApp as start, USERS } from '../src/testing/index.ts';

export { USERS };
export const startApp = (env: Record<string, string> = {}) =>
    start({ entry: new URL('./app/index.ts', import.meta.url), env });
