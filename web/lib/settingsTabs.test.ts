import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isBasePath, pageKey, pathForTab, tabFromPath, visibleSettingsTabs } from './settingsTabs.ts';

const own = ['sources', 'storage'];
const member = { admin: false };
const admin = { admin: true };

describe('settings tabs', () => {
    it('an app without sign-in: General and its own tabs, never Account or Admin', () => {
        assert.deepEqual(visibleSettingsTabs({ appTabs: own, auth: false, user: null }), ['general', ...own]);
        assert.deepEqual(visibleSettingsTabs({ appTabs: own, auth: false, user: admin }), ['general', ...own]);
        assert.deepEqual(visibleSettingsTabs({ appTabs: [], auth: false, user: null }), ['general']);
    });
    it('an app with its own sign-in (auth: false) may have its own Account tab', () => {
        assert.deepEqual(visibleSettingsTabs({ appTabs: ['servers', 'account'], auth: false, user: null }), [
            'general',
            'servers',
            'account',
        ]);
        assert.deepEqual(visibleSettingsTabs({ appTabs: ['account', 'admin'], auth: false, user: null }), [
            'general',
            'account',
        ]);
    });
    it('a member: General, the app’s tabs, Account; no Admin', () => {
        assert.deepEqual(visibleSettingsTabs({ appTabs: own, auth: true, user: member }), [
            'general',
            ...own,
            'account',
        ]);
    });
    it('an admin always gets Admin, last', () => {
        assert.deepEqual(visibleSettingsTabs({ appTabs: own, auth: true, user: admin }), [
            'general',
            ...own,
            'account',
            'admin',
        ]);
        assert.deepEqual(visibleSettingsTabs({ appTabs: [], auth: true, user: admin }), [
            'general',
            'account',
            'admin',
        ]);
    });
    it('not signed in yet: no Account, no Admin', () => {
        assert.deepEqual(visibleSettingsTabs({ appTabs: own, auth: true, user: null }), ['general', ...own]);
    });
    it('only: the tabs named, in the usual order', () => {
        assert.deepEqual(visibleSettingsTabs({ appTabs: own, auth: true, user: admin, only: ['storage', 'account'] }), [
            'storage',
            'account',
        ]);
    });
    it('an app tab can’t take a kit tab’s id', () => {
        assert.deepEqual(visibleSettingsTabs({ appTabs: ['admin', 'storage', 'general'], auth: true, user: member }), [
            'general',
            'storage',
            'account',
        ]);
    });
});

describe('settings addresses', () => {
    const visible = ['general', 'storage', 'account'];
    it('/settings is General, /settings/<id> its tab', () => {
        assert.equal(tabFromPath('/settings', '/settings', visible), 'general');
        assert.equal(tabFromPath('/settings/', '/settings', visible), 'general');
        assert.equal(tabFromPath('/settings/storage', '/settings', visible), 'storage');
        assert.equal(tabFromPath('/settings/account', '/settings/', visible), 'account');
    });
    it('a tab this person can’t see opens General (Admin for a member, an unknown id)', () => {
        assert.equal(tabFromPath('/settings/admin', '/settings', visible), 'general');
        assert.equal(tabFromPath('/settings/nope', '/settings', visible), 'general');
    });
    it('without General, an unknown tab opens the first one shown', () => {
        assert.equal(tabFromPath('/settings', '/settings', ['wellbeing']), 'wellbeing');
        assert.equal(tabFromPath('/settings/storage', '/settings', ['wellbeing']), 'wellbeing');
    });
    it('the page’s own address names no tab', () => {
        assert.ok(isBasePath('/settings', '/settings'));
        assert.ok(isBasePath('/settings/', '/settings'));
        assert.ok(!isBasePath('/settings/storage', '/settings'));
    });
    it('an old ?tab= link still opens its tab', () => {
        assert.equal(tabFromPath('/settings', '/settings', visible, 'storage'), 'storage');
        assert.equal(tabFromPath('/settings', '/settings', visible, ['storage']), 'general');
    });
    it('General is the page’s own address', () => {
        assert.equal(pathForTab('general', '/settings'), '/settings');
        assert.equal(pathForTab('admin', '/settings'), '/settings/admin');
        assert.equal(pathForTab('storage', '/prefs/'), '/prefs/storage');
    });
    it('a tabbed route keeps one page key across its tabs', () => {
        const matched = [{ path: '/settings/:tab?' }] as unknown as Parameters<typeof pageKey>[0]['matched'];
        assert.equal(pageKey({ path: '/settings/admin', meta: { tabs: true }, matched }), '/settings/:tab?');
        assert.equal(pageKey({ path: '/settings', meta: { tabs: true }, matched }), '/settings/:tab?');
        assert.equal(pageKey({ path: '/items/3', meta: {}, matched }), '/items/3');
    });
});
