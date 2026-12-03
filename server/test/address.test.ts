// The outbound guard (server/src/storage/address.ts): what a typed server address becomes, and which
// addresses are refused because they point inside the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicIp, parseServer, assertPublicHost } from '../src/storage/address.ts';

test('public and internal IP addresses', () => {
    for (const ip of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111'])
        assert.equal(isPublicIp(ip), true, ip);
    for (const ip of [
        '127.0.0.1',
        '10.1.2.3',
        '172.16.0.1',
        '172.31.255.255',
        '192.168.1.10',
        '169.254.169.254',
        '100.64.0.1',
        '0.0.0.0',
        '224.0.0.1',
        '255.255.255.255',
        '::1',
        '::',
        'fe80::1',
        'fd00::1',
        '::ffff:127.0.0.1',
        '::ffff:10.0.0.1',
        '64:ff9b::a00:1',
        'not an ip',
    ])
        assert.equal(isPublicIp(ip), false, ip);
});

test('a typed address becomes the server’s base address', () => {
    assert.equal(parseServer('cloud.example.com'), 'https://cloud.example.com');
    assert.equal(parseServer('  https://cloud.example.com/  '), 'https://cloud.example.com');
    assert.equal(parseServer('example.com/nextcloud/'), 'https://example.com/nextcloud');
    assert.equal(parseServer('https://cloud.example.com/index.php/apps/files/?dir=/'), 'https://cloud.example.com');
    assert.equal(parseServer('https://example.com/nc/apps/files'), 'https://example.com/nc');
    assert.equal(parseServer('https://cloud.example.com:8443'), 'https://cloud.example.com:8443');
});

test('refused addresses say why', () => {
    const refused = (raw: unknown, re: RegExp) => assert.throws(() => parseServer(raw), re);
    refused('', /Type your Nextcloud/);
    refused(42, /Type your Nextcloud/);
    refused('http://cloud.example.com', /https/);
    refused('ftp://cloud.example.com', /https/);
    refused('https://me:secret@cloud.example.com', /name and password/);
    refused('https://localhost', /not a web address/);
    refused('https://127.0.0.1', /not reachable/);
    refused('https://[::1]', /not reachable/);
    refused('https://192.168.1.5/nextcloud', /not reachable/);
    refused('https://nas.local', /not reachable/);
    refused('https://x'.padEnd(400, 'x'), /too long/);
});

test('development allowance: http and local addresses', () => {
    assert.equal(parseServer('http://localhost:8088', true), 'http://localhost:8088');
    assert.equal(parseServer('http://192.168.1.5/nc/', true), 'http://192.168.1.5/nc');
});

test('a name is checked by what it resolves to', async () => {
    await assert.rejects(assertPublicHost('localhost'), /not reachable/);
    await assert.rejects(assertPublicHost('127.0.0.1'), /not reachable/);
    await assert.rejects(assertPublicHost('[::1]'), /not reachable/);
    await assertPublicHost('1.1.1.1');
});
