// The outbound guard for a server the person names (their Nextcloud): https only, and never an
// address inside this server's own network (loopback, private ranges, link-local, cloud metadata…),
// so a typed address can't make the app reach what only the server sees. Checked when the address is
// typed and again before every request (a name can be pointed elsewhere later). `allowLocal` is for
// development only: a Nextcloud in Docker on http://localhost.
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { lookup as lookupCb, type LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { fail } from '../fail.ts';

const blocked = new BlockList();
for (const [net, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
] as const)
    blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
    // The unspecified address, loopback and the old IPv4-compatible form (::a.b.c.d)
    ['::', 96],
    // IPv4 embedded in IPv6 (NAT64, SIIT, 6to4, Teredo): the IPv4 inside could be any of the above.
    // IPv4-mapped addresses (::ffff:a.b.c.d) need no rule: BlockList checks them against the IPv4 rules
    ['::ffff:0:0:0', 96],
    ['64:ff9b::', 96],
    ['64:ff9b:1::', 48],
    ['2002::', 16],
    // IETF special-purpose addresses, Teredo (2001::/32) among them
    ['2001::', 23],
    ['100::', 64],
    ['2001:db8::', 32],
    ['fc00::', 7],
    ['fe80::', 10],
    ['fec0::', 10],
    ['ff00::', 8],
] as const)
    blocked.addSubnet(net, prefix, 'ipv6');

/** True for an address on the public internet; false for loopback, private, link-local, reserved. */
export function isPublicIp(ip: string): boolean {
    const v = isIP(ip);
    if (!v) return false;
    return !blocked.check(ip, v === 4 ? 'ipv4' : 'ipv6');
}

const bad = (message: string) => fail(400, message, 'address_invalid');

/**
 * The server's base address from what the person typed: "cloud.example.com", a pasted page of it
 * ("…/index.php/apps/files/"), or a Nextcloud in a sub-folder ("example.com/nextcloud").
 * Throws a message for people when it can't be used.
 */
export function parseServer(raw: unknown, allowLocal = false): string {
    let text = typeof raw === 'string' ? raw.trim() : '';
    if (!text) throw bad('Type your Nextcloud’s address.');
    if (text.length > 300) throw bad('This address is too long.');
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
    let u: URL;
    try {
        u = new URL(text);
    } catch {
        throw bad('This is not a web address.');
    }
    if (u.protocol !== 'https:' && !(allowLocal && u.protocol === 'http:')) throw bad('Use an https:// address.');
    if (u.username || u.password) throw bad('Leave the name and password out of the address.');
    // "localhost." is localhost: a name's trailing dot is dropped before it is judged
    if (u.hostname.endsWith('.')) u.hostname = u.hostname.replace(/\.+$/, '');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!host) throw bad('This is not a web address.');
    if (!host.includes('.') && !isIP(host) && !allowLocal) throw bad('This is not a web address.');
    if (!allowLocal && (isIP(host) ? !isPublicIp(host) : /(^|\.)(localhost|local|internal)$/i.test(host)))
        throw bad('This address is not reachable from the internet.');
    // A pasted page of the server: keep what comes before Nextcloud's own paths
    const path = u.pathname.replace(/\/(index\.php|remote\.php|apps|login|ocs|s)(\/.*)?$/i, '').replace(/\/+$/, '');
    return `${u.origin}${path}`;
}

/** Throws when the name points (also) inside the network. Every resolved address must be public. */
export async function assertPublicHost(hostname: string): Promise<void> {
    const host = hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    let ips: string[];
    if (isIP(host)) ips = [host];
    else {
        try {
            ips = (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
        } catch {
            throw fail(400, 'No server answers at this address.', 'address_unknown');
        }
    }
    if (!ips.length || !ips.every(isPublicIp))
        throw fail(400, 'This address is not reachable from the internet.', 'address_invalid');
}

/** The error code of a connection the guard refused at connect time (see guardedLookup). */
export const BLOCKED = 'EADDRBLOCKED';

/**
 * A DNS lookup for outgoing connections that refuses any name resolving inside the network. The name
 * is checked when the address is typed and before each request, but the connection resolves it again:
 * a name answering a public address to the check and a private one to the connection (DNS rebinding)
 * would get through. Doing the check in the connection's own lookup closes that gap: the address
 * judged is the one connected to.
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
    lookupCb(hostname, { ...options, all: true, verbatim: true }, (err, addresses: LookupAddress[]) => {
        if (err) return callback(err, '', 4);
        if (!addresses.length || !addresses.every((a) => isPublicIp(a.address)))
            return callback(
                Object.assign(new Error(`${hostname} resolves inside the network`), { code: BLOCKED }),
                '',
                4
            );
        if ((options as { all?: boolean }).all)
            (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
    });
};
