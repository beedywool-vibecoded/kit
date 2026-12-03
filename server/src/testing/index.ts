// What an app's tests use: the app started against a fake BlackLight, and fakes of Google, Telegram
// and Nextcloud. Nothing here reaches a real service.
export { startApp, USERS, type StartOptions } from './helpers.ts';
export { fakeSso, CLIENT_SECRET, type FakeUser } from './fake-sso.ts';
export { fakeGoogle } from './fake-google.ts';
export { fakeTelegram, DEMO_ACCOUNTS } from './fake-telegram.ts';
export { fakeNextcloud } from './fake-nextcloud.ts';
