// The real Telegram client: a user account over MTProto, through GramJS. Loaded only when Telegram is
// configured and used (telegram.ts imports it lazily), so an app that connects nothing never pays for
// it. The session lives in memory as a string (StringSession): GramJS writes nothing to the disk.
// Downloads go to the DC that holds the document (from Stash).
import { randomBytes } from 'node:crypto';
import bigInt from 'big-integer';
// Everything through the package's root: GramJS is CommonJS with circular requires that only
// resolve when its index loads first, and Bun doesn't promise the order in which it loads a file's
// CommonJS imports (StringSession.js first fails with "The superclass is not a constructor").
import { Api, TelegramClient, errors, extensions, password as tgPassword, sessions } from 'telegram';
import type { LogLevel } from 'telegram/extensions/Logger.js';
import { app } from '../config.ts';
import type { TgChannel, TgClient, TgDocument, TgFactory, TgUser } from './telegram-client.ts';

const { FileMigrateError } = errors;
const { Logger } = extensions;
const { computeCheck } = tgPassword;
const { StringSession } = sessions;
type StringSession = InstanceType<typeof StringSession>;

const rpc = (errorMessage: string) => Object.assign(new Error(errorMessage), { errorMessage });

const userOf = (u: Api.TypeUser): TgUser => {
    if (!(u instanceof Api.User)) throw rpc('USER_EMPTY');
    return {
        id: u.id.toString(),
        name: [u.firstName, u.lastName].filter(Boolean).join(' '),
        username: u.username ?? '',
        phone: u.phone ?? '',
    };
};

const inputChannel = (ch: TgChannel) => new Api.InputChannel({ channelId: bigInt(ch.id), accessHash: bigInt(ch.hash) });
const channelOf = (c: Api.Channel): TgChannel => ({
    id: c.id.toString(),
    hash: (c.accessHash ?? bigInt(0)).toString(),
    title: c.title,
});
const randomLong = () => bigInt(randomBytes(8).readBigInt64BE().toString());

/** What the app's channel says about itself (telegram.ts, configureTelegram). */
let channelAbout = () => `${app().appName}’s files.`;
export const setChannelAbout = (f: () => string) => (channelAbout = f);

export function gramjsFactory(apiId: number, apiHash: string): TgFactory {
    return async (saved) => {
        const client = new TelegramClient(new StringSession(saved), apiId, apiHash, {
            connectionRetries: 3,
            baseLogger: new Logger('error' as LogLevel),
            // Shown in the account's own active sessions: the app, not the person's phone
            deviceModel: `${app().appName} server`,
            systemVersion: 'Linux',
            appVersion: '1.0',
        });
        await client.connect();
        // Documents of the channel, by message id: their location (file reference) for upload.getFile
        const docs = new Map<string, Api.Document>();

        async function documentOf(ch: TgChannel, msgId: number, fresh = false): Promise<Api.Document> {
            const key = `${ch.id}:${msgId}`;
            const hit = docs.get(key);
            if (hit && !fresh) return hit;
            const res = await client.invoke(
                new Api.channels.GetMessages({ channel: inputChannel(ch), id: [new Api.InputMessageID({ id: msgId })] })
            );
            const m = 'messages' in res ? res.messages[0] : undefined;
            const doc =
                m instanceof Api.Message && m.media instanceof Api.MessageMediaDocument ? m.media.document : undefined;
            if (!(doc instanceof Api.Document)) throw rpc('MESSAGE_ID_INVALID');
            docs.set(key, doc);
            if (docs.size > 2000) docs.delete(docs.keys().next().value!);
            return doc;
        }

        async function getFile(doc: Api.Document, offset: number, limit: number): Promise<Buffer> {
            const req = new Api.upload.GetFile({
                location: new Api.InputDocumentFileLocation({
                    id: doc.id,
                    accessHash: doc.accessHash,
                    fileReference: doc.fileReference,
                    thumbSize: '',
                }),
                offset: bigInt(offset),
                limit,
            });
            let dc = doc.dcId;
            for (let tries = 0; ; tries++) {
                try {
                    const res =
                        dc === client.session.dcId
                            ? await client.invoke(req)
                            : await client.invokeWithSender(req, await client.getSender(dc));
                    if (!(res instanceof Api.upload.File)) throw rpc('CDN_NOT_SUPPORTED');
                    return Buffer.from(res.bytes);
                } catch (e) {
                    if (e instanceof FileMigrateError && tries < 2) {
                        dc = e.newDc;
                        continue;
                    }
                    throw e;
                }
            }
        }

        const tg: TgClient = {
            raw: client,
            session: () => (client.session as StringSession).save(),
            async sendCode(phone) {
                const r = await client.sendCode({ apiId, apiHash }, phone);
                return { hash: r.phoneCodeHash, viaApp: r.isCodeViaApp };
            },
            async signIn(phone, hash, code) {
                try {
                    const r = await client.invoke(
                        new Api.auth.SignIn({ phoneNumber: phone, phoneCodeHash: hash, phoneCode: code })
                    );
                    if (r instanceof Api.auth.AuthorizationSignUpRequired) throw rpc('PHONE_NUMBER_UNOCCUPIED');
                    return userOf(r.user);
                } catch (e) {
                    // Two-step verification: the account wants its password before the session is opened
                    if ((e as { errorMessage?: string }).errorMessage === 'SESSION_PASSWORD_NEEDED') return null;
                    throw e;
                }
            },
            async passwordHint() {
                return (await client.invoke(new Api.account.GetPassword())).hint ?? '';
            },
            async checkPassword(password) {
                const pw = await client.invoke(new Api.account.GetPassword());
                const r = await client.invoke(
                    new Api.auth.CheckPassword({ password: await computeCheck(pw, password) })
                );
                if (r instanceof Api.auth.AuthorizationSignUpRequired) throw rpc('PHONE_NUMBER_UNOCCUPIED');
                return userOf(r.user);
            },
            async channel(known) {
                if (known) {
                    try {
                        const r = await client.invoke(new Api.channels.GetChannels({ id: [inputChannel(known)] }));
                        const c = r.chats[0];
                        if (c instanceof Api.Channel && !c.left) return channelOf(c);
                    } catch {
                        // gone (deleted from Telegram): found again below, or made anew
                    }
                }
                for (const d of await client.getDialogs({ limit: 500 })) {
                    const c = d.entity;
                    if (c instanceof Api.Channel && c.creator && c.broadcast && c.title === app().appName)
                        return channelOf(c);
                }
                const made = await client.invoke(
                    new Api.channels.CreateChannel({
                        title: app().appName,
                        about: channelAbout(),
                        broadcast: true,
                    })
                );
                const c = 'chats' in made ? made.chats.find((x) => x instanceof Api.Channel) : undefined;
                if (!(c instanceof Api.Channel)) throw rpc('CHANNEL_NOT_CREATED');
                return channelOf(c);
            },
            async savePart(fileId, part, parts, big, bytes) {
                const ok = big
                    ? await client.invoke(
                          new Api.upload.SaveBigFilePart({
                              fileId: bigInt(fileId),
                              filePart: part,
                              fileTotalParts: parts,
                              bytes,
                          })
                      )
                    : await client.invoke(
                          new Api.upload.SaveFilePart({ fileId: bigInt(fileId), filePart: part, bytes })
                      );
                if (!ok) throw rpc('FILE_PART_INVALID');
            },
            async sendDocument(ch, fileId, parts, big, { name, type, caption }) {
                const file = big
                    ? new Api.InputFileBig({ id: bigInt(fileId), parts, name })
                    : new Api.InputFile({ id: bigInt(fileId), parts, name, md5Checksum: '' });
                const r = await client.invoke(
                    new Api.messages.SendMedia({
                        peer: new Api.InputPeerChannel({ channelId: bigInt(ch.id), accessHash: bigInt(ch.hash) }),
                        media: new Api.InputMediaUploadedDocument({
                            file,
                            mimeType: type,
                            attributes: [new Api.DocumentAttributeFilename({ fileName: name })],
                            forceFile: true,
                        }),
                        message: caption,
                        randomId: randomLong(),
                    })
                );
                const updates = r instanceof Api.Updates || r instanceof Api.UpdatesCombined ? r.updates : [];
                for (const u of updates) {
                    if (
                        (u instanceof Api.UpdateNewChannelMessage || u instanceof Api.UpdateNewMessage) &&
                        u.message instanceof Api.Message
                    ) {
                        const m = u.message;
                        if (m.media instanceof Api.MessageMediaDocument && m.media.document instanceof Api.Document)
                            docs.set(`${ch.id}:${m.id}`, m.media.document);
                        return m.id;
                    }
                }
                throw rpc('MESSAGE_NOT_SENT');
            },
            async readBlock(ch, msgId, offset, limit) {
                let doc = await documentOf(ch, msgId);
                try {
                    return await getFile(doc, offset, limit);
                } catch (e) {
                    // File references expire: the message is read again for a fresh one
                    if (!/^FILE_REFERENCE_/.test((e as { errorMessage?: string }).errorMessage ?? '')) throw e;
                    doc = await documentOf(ch, msgId, true);
                    return getFile(doc, offset, limit);
                }
            },
            async listDocuments(ch, limit) {
                const out: TgDocument[] = [];
                const list = await client.getMessages(
                    new Api.InputPeerChannel({ channelId: bigInt(ch.id), accessHash: bigInt(ch.hash) }),
                    { limit, filter: new Api.InputMessagesFilterDocument() }
                );
                for (const m of list) {
                    if (!(m instanceof Api.Message) || !(m.media instanceof Api.MessageMediaDocument)) continue;
                    const d = m.media.document;
                    if (!(d instanceof Api.Document)) continue;
                    docs.set(`${ch.id}:${m.id}`, d);
                    const fn = d.attributes.find((a) => a instanceof Api.DocumentAttributeFilename);
                    out.push({
                        id: m.id,
                        name: fn instanceof Api.DocumentAttributeFilename ? fn.fileName : '',
                        caption: m.message ?? '',
                        size: Number(d.size.toString()),
                        date: m.date * 1000,
                    });
                }
                return out;
            },
            async deleteMessages(ch, ids) {
                await client.invoke(new Api.channels.DeleteMessages({ channel: inputChannel(ch), id: ids }));
                for (const id of ids) docs.delete(`${ch.id}:${id}`);
            },
            async logOut() {
                await client.invoke(new Api.auth.LogOut());
            },
            async close() {
                await client.destroy();
            },
        };
        return tg;
    };
}
