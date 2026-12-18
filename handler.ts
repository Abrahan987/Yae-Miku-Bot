import './config.ts';
import type { WASocket } from 'baileys';
import { serialize, UserJid, decodeJid, learnLid } from '#simple';
import { rememberContacts, rememberGroupParticipants, rememberHistory, rememberLidMapping, rememberSender } from './src/lib/display-name.ts';
import { createMentions, rememberMentionAddresses, setMentionRosterSource } from './src/lib/simple.ts';
import { getUser, getGroup, updateUser, incrementCommandCount, incrementMessageCount, getSetting, isGroupUserMuted, getGroupRestriction, getPrimary, isPrivateModeEnabled, isBotMuted } from '#db';
import { commandMap, pluginData } from '#loader';
import { findActivePrimarySocket, handoffPrimaryIfInactive } from './src/lib/botcontext.ts';
import { isAntilinkEnabled, containsLink, containsWhatsappLink } from './src/lib/antilink.ts';
import { getWelcomeConfig, sendWelcome, type WelcomeKind } from './src/lib/welcome.ts';
import { handleGachaAccept, touchUser, getRoll } from './src/lib/gacha.ts';
import { LRUCache } from 'lru-cache';
import { isOwner as isOwnerPerm } from './src/lib/perms.ts';
import { runWithBot, installBotIdentity, installMediaSendLimit, getMainSocket, setMainSocket, trackBotConnection } from './src/lib/botcontext.ts';
import { findParticipant, userKey } from './src/lib/simple.ts';

installBotIdentity();

const DUP_LIMIT = 2000;
const metaTtlMs = 300000;
const processedIdsSet = new Set<string>();
const socketIds = new WeakMap<object, number>();
let nextSocketId = 0;

const groupMetaCache = new LRUCache<string, { metadata: any; ts: number }>({
    max: 500,
    ttl: metaTtlMs
});

const groupMetaFailures = new LRUCache<string, number>({ max: 500, ttl: 60000 });
const groupMetaRequests = new Map<string, Promise<any>>();

function socketId(sock: object): number {
    let id = socketIds.get(sock);

    if (id === undefined) {
        id = ++nextSocketId;
        socketIds.set(sock, id);
    }

    return id;
}

export function invalidateGroupCache(chatId: string): void {
    if (!chatId) return;

    for (const key of Array.from(groupMetaCache.keys())) {
        if (key.endsWith(`:${chatId}`)) {
            groupMetaCache.delete(key);
        }
    }

    for (const key of Array.from(groupMetaFailures.keys())) {
        if (key.endsWith(`:${chatId}`)) {
            groupMetaFailures.delete(key);
        }
    }
}

function isDuplicate(key: string): boolean {
    if (processedIdsSet.has(key)) return true;

    processedIdsSet.add(key);

    if (processedIdsSet.size > DUP_LIMIT) {
        const oldest = processedIdsSet.values().next().value;

        if (oldest !== undefined) {
            processedIdsSet.delete(oldest);
        }
    }

    return false;
}

const countedIds = new Set<string>();

function countMessage(
    chatId: string,
    userJid: string,
    msgId: string
): void {
    if (!chatId || !userJid || !msgId) return;

    const key = `${chatId}:${msgId}`;

    if (countedIds.has(key)) return;

    touchUser(chatId, userJid);

    countedIds.add(key);

    if (countedIds.size > DUP_LIMIT) {
        const oldest = countedIds.values().next().value;

        if (oldest !== undefined) {
            countedIds.delete(oldest);
        }
    }

    try {
        incrementMessageCount(chatId, userJid);
    } catch {}
}

const normalizeNumber = (x: string) =>
    String(x || '')
        .split('@')[0]
        .split(':')[0]
        .replace(/[^\d]/g, '')
        .trim();

const stripMexOne = (num: string) =>
    num.startsWith('521') ? '52' + num.slice(3) : num;

const yae = (title: string, body: string) =>
    `${(global as any).namebot}\n\n🍓͜ᩧ𑂳ᰍ  ${title}\n\n🪷 ${body}\n\nꨄ︎ ${(global as any).nmcreador}`;

const recentEvents = new LRUCache<string, true>({ max: 2000, ttl: 15000 });

function isRecentEvent(key: string): boolean {
    if (recentEvents.has(key)) return true;
    recentEvents.set(key, true);
    return false;
}

function defaultTemplate(kind: WelcomeKind): string {
    return kind === 'welcome'
        ? yae(
            '𝙱𝙸𝙴𝙽𝚅𝙴𝙽𝙸𝙳𝙾',
            'Hola @user, bienvenido/a a *@group*\n\n📌 Ahora somos *@members* miembros.'
        )
        : yae(
            '𝙳𝙴𝚂𝙿𝙴𝙳𝙸𝙳𝙰',
            '@user salió de *@group*\n\n📌 Quedamos *@members* miembros.'
        );
}

function isPrimaryBot(sock: any, primary: string): boolean {
    if (!primary) return true;

    const botId = normalizeNumber(sock.user?.id || '');
    const botLid = normalizeNumber(sock.user?.lid || '');
    const primaryNorm = normalizeNumber(primary);

    const botIds = [
        botId,
        stripMexOne(botId),
        botLid,
        stripMexOne(botLid)
    ].filter(Boolean);

    const primaryIds = [
        primaryNorm,
        stripMexOne(primaryNorm)
    ].filter(Boolean);

    return botIds.some(id => primaryIds.includes(id));
}

function getAdminSet(participants: any[]): Set<string> {
    const set = new Set<string>();

    for (const p of participants || []) {
        if (p.admin !== 'admin' && p.admin !== 'superadmin') continue;

        for (const id of [p.id, p.lid, p.phoneNumber]) {
            if (!id) continue;

            const n = normalizeNumber(id);

            set.add(n);
            set.add(stripMexOne(n));
            set.add(id);
            set.add(decodeJid(id));
        }
    }

    return set;
}

async function getGroupMetadata(
    sock: any,
    chatId: string
): Promise<any> {
    const key = `${normalizeNumber(sock.user?.id || '')}:${chatId}`;

    const cached = groupMetaCache.get(key);

    if (cached?.metadata) return cached.metadata;

    const now = Date.now();
    const retryAt = groupMetaFailures.get(key) || 0;

    if (retryAt > now) return null;

    if (retryAt) groupMetaFailures.delete(key);

    const pending = groupMetaRequests.get(key);

    if (pending) return pending;

    const request = (async () => {
        try {
            const metadata = await sock.groupMetadata(chatId);

            if (metadata) {
                rememberGroupParticipants(
                    metadata.participants || []
                );

                groupMetaCache.set(key, {
                    metadata,
                    ts: Date.now()
                });

                groupMetaFailures.delete(key);

                return metadata;
            }

            groupMetaFailures.set(key, Date.now() + 10000);

        } catch (error: any) {
            const rateLimited =
                Number(error?.data) === 429 ||
                Number(error?.output?.statusCode) === 429 ||
                String(error?.message || '').includes('rate-overlimit');

            groupMetaFailures.set(
                key,
                Date.now() + (rateLimited ? 60000 : 10000)
            );

            if (!rateLimited) {
                console.error('[GROUP METADATA]:', error);
            }
        }

        return null;
    })();

    groupMetaRequests.set(key, request);

    try {
        return await request;
    } finally {
        if (groupMetaRequests.get(key) === request) {
            groupMetaRequests.delete(key);
        }
    }
}

const downloaderDomains: Record<string, string[]> = {
    tiktok: ['tiktok.com'],
    tt: ['tiktok.com'],
    ttdl: ['tiktok.com'],
    instagram: ['instagram.com'],
    ig: ['instagram.com'],
    igdl: ['instagram.com'],
    facebook: ['facebook.com', 'fb.watch'],
    fb: ['facebook.com', 'fb.watch'],
    play: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    mp3: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    ytmp3: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    ytaudio: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    playaudio: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    play2: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    mp4: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    ytmp4: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    ytvideo: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    playvideo: ['youtube.com', 'youtu.be', 'youtube-nocookie.com']
};

function isSupportedDownloaderLink(
    command: string,
    text: string
): boolean {
    const domains = downloaderDomains[command];

    if (!domains) return false;

    const links = text.match(
        /(?:https?:\/\/|www\.)[^\s]+|(?:^|\s)[a-z0-9.-]+\.(?:com|net|org|io|gg|xyz|me|info|co|tv|app|link|site|online)(?:\/\S*)?/gi
    );

    if (!links?.length) return false;

    return links.every(link => {
        const value = link.trim().replace(/[),.!?]+$/, '');

        try {
            const url = new URL(
                /^https?:\/\//i.test(value)
                    ? value
                    : `https://${value}`
            );

            return domains.some(
                domain =>
                    url.hostname === domain ||
                    url.hostname.endsWith(`.${domain}`)
            );

        } catch {
            return false;
        }
    });
}

async function handleAntilink(
    sock: any,
    msg: any,
    rawMsg: any,
    text: string,
    allowDownloaderLink = false
): Promise<boolean> {
    if (!msg.isGroup || rawMsg?.key?.fromMe) return false;
    if (!containsLink(text)) return false;
    if (!isAntilinkEnabled(msg.from)) return false;
    if (allowDownloaderLink) return false;

    try {
        const metadata = await getGroupMetadata(sock, msg.from);
        const participants: any[] = metadata?.participants || [];
        const adminSet = getAdminSet(participants);

        const raw =
            rawMsg?.key?.participant ||
            rawMsg?.participant ||
            msg.sender ||
            '';

        let resolved = raw;

        try {
            resolved = UserJid(sock, msg.from, raw) || raw;
        } catch {}

        const nums = [resolved, msg.sender, raw]
            .map(normalizeNumber)
            .filter(Boolean)
            .flatMap((n: string) => [n, stripMexOne(n)]);

        const isOwner = isOwnerPerm(sock, msg, rawMsg);

        const isAdmin =
            nums.some(n => adminSet.has(n)) ||
            adminSet.has(raw) ||
            adminSet.has(msg.sender);

        if (isOwner || isAdmin) return false;

        const isWaLink = containsWhatsappLink(text);

        try {
            await sock.sendMessage(msg.from, {
                delete: rawMsg.key
            });
        } catch (e) {
            console.error('[ANTILINK DELETE]:', e);
        }

        const tags = createMentions(
            msg.from,
            sock,
            msg,
            participants
        );

        const name = tags.tag(raw);
        const mentions = tags.ids([raw]);

        if (isWaLink) {
            const target = participants.find((p: any) =>
                nums.includes(normalizeNumber(p.id)) ||
                nums.includes(normalizeNumber(p.lid || '')) ||
                nums.includes(normalizeNumber(p.phoneNumber || ''))
            );

            const targetId = target?.id || raw;

            let kicked = false;

            try {
                await sock.groupParticipantsUpdate(
                    msg.from,
                    [targetId],
                    'remove'
                );

                kicked = true;

            } catch (e) {
                console.error('[ANTILINK KICK]:', e);
            }

            void sock.sendMessage(msg.from, {
                text: yae(
                    '𝙰𝙽𝚃𝙸𝙻𝙸𝙽𝙺',
                    kicked
                        ? `${name} envió un *link de WhatsApp*. Mensaje eliminado y usuario expulsado.`
                        : `${name} envió un *link de WhatsApp*. Mensaje eliminado, pero no pude expulsarlo (el bot debe ser *administrador*).`
                ),
                mentions
            }).catch(() => {});

            return true;
        }

        void sock.sendMessage(msg.from, {
            text: yae(
                '𝙰𝙽𝚃𝙸𝙻𝙸𝙽𝙺',
                `${name} los links no están permitidos en este grupo.`
            ),
            mentions
        }).catch(() => {});

        return true;

    } catch (e) {
        console.error('[ANTILINK ERROR]:', e);

        return false;
    }
}

function extractCommandInfo(
    text: string
): { cleanCmd: string; usedPrefix: string } | null {
    const prefixes = (global as any).prefix || '.';

    let usedPrefix = '';

    if (Array.isArray(prefixes)) {
        usedPrefix =
            prefixes.find((p: string) => text.startsWith(p)) || '';

    } else if (
        typeof prefixes === 'string' &&
        text.startsWith(prefixes)
    ) {
        usedPrefix = prefixes;
    }

    if (!usedPrefix && !(global as any).noPrefix) {
        return null;
    }

    let start = usedPrefix.length;

    while (
        start < text.length &&
        text.charCodeAt(start) === 32
    ) {
        start++;
    }

    let end = text.indexOf(' ', start);

    if (end === -1) end = text.length;

    const cleanCmd = text.slice(start, end).toLowerCase();

    return cleanCmd
        ? { cleanCmd, usedPrefix }
        : null;
}

const lidMisses = new LRUCache<string, true>({ max: 2000, ttl: 15000 });
const pendingIdentities = new LRUCache<string, Promise<void>>({ max: 1000, ttl: 30000 });

const ownerLidLookups = new WeakMap<
    object,
    Map<string, {
        until: number;
        pending: Promise<void>;
    }>
>();

async function learnOwnerLids(sock: any): Promise<void> {
    const mapping = sock?.signalRepository?.lidMapping;

    if (typeof mapping?.getLIDForPN !== 'function') return;

    let lookups = ownerLidLookups.get(sock);

    if (!lookups) {
        lookups = new Map();

        ownerLidLookups.set(sock, lookups);
    }

    const owners = ([] as any[])
        .concat((global as any).owner || [])
        .map(owner => normalizeNumber(String(owner)))
        .filter(Boolean);

    await Promise.all(owners.map(async owner => {
        const existing = lookups!.get(owner);

        if (existing && existing.until > Date.now()) {
            return existing.pending;
        }

        const phone = `${owner}@s.whatsapp.net`;

        const pending = (async () => {
            try {
                const lid = decodeJid(
                    await mapping.getLIDForPN(phone)
                );

                if (lid.endsWith('@lid')) {
                    learnLid(lid, phone);
                }

            } catch (error) {
                console.error('[OWNER LID LOOKUP]:', error);
            }
        })();

        lookups!.set(owner, {
            until: Date.now() + 60000,
            pending
        });

        await pending;
    }));
}

async function learnSenderIdentity(
    sock: any,
    rawMsg: any
): Promise<void> {
    try {
        const key = rawMsg?.key || {};

        learnLid((sock.user as any)?.lid, sock.user?.id);
        const participant = key.participant || rawMsg?.participant;
        learnLid(participant, key.participantAlt);
        learnLid(participant, key.participantPn);
        learnLid(key.remoteJid, key.remoteJidAlt);

        const chatId: string = key.remoteJid || '';

        const sender: string = decodeJid(
            chatId.endsWith('@g.us')
                ? participant
                : key.remoteJid
        );

        if (key.fromMe || !sender.endsWith('@lid')) return;

        if (UserJid(sock, chatId, sender).endsWith('@s.whatsapp.net')) {
            return;
        }

        const cacheKey = `${socketId(sock)}:${sender}`;

        const main = getMainSocket();
        if (main && main !== sock && decodeJid(main.user?.lid) === sender) {
            learnLid(sender, main.user?.id);
            if (UserJid(sock, chatId, sender).endsWith('@s.whatsapp.net')) return;
        }
        if (lidMisses.has(cacheKey)) return;
        const pending = pendingIdentities.get(cacheKey);
        if (pending) return await pending;

        const request = (async () => {
            const sources = main && main !== sock ? [sock, main] : [sock];
            for (const source of sources) {
                try {
                    const phone = decodeJid(await source.signalRepository?.lidMapping?.getPNForLID?.(sender));
                    if (/^\d+@s\.whatsapp\.net$/.test(phone)) {
                        learnLid(sender, phone);
                        return;
                    }
                } catch (error) {
                    console.error('[LID LOOKUP]:', error);
                }
            }
            if (chatId.endsWith('@g.us')) await getGroupMetadata(sock, chatId);
            if (!UserJid(sock, chatId, sender).endsWith('@s.whatsapp.net')) {
                await Promise.all(sources.map(learnOwnerLids));
            }
            if (!UserJid(sock, chatId, sender).endsWith('@s.whatsapp.net')) {
                lidMisses.set(cacheKey, true);
            }
        })();
        pendingIdentities.set(cacheKey, request);
        try {
            await request;
        } finally {
            if (pendingIdentities.peek(cacheKey) === request) pendingIdentities.delete(cacheKey);
        }
    } catch (error) {
        console.error('[SENDER IDENTITY]:', error);
    }
}

export function handler(sock: WASocket) {
    installMediaSendLimit(sock);

    setMentionRosterSource(sock, chatId =>
        groupMetaCache.get(
            `${normalizeNumber(sock.user?.id || '')}:${chatId}`
        )?.metadata?.participants
    );

    if ((sock as any).ws?.isOpen) {
        trackBotConnection(sock, 'open');
    }

    if (!(sock as any).subbotPhone) {
        setMainSocket(sock);
    }

    const on = (
        name: string,
        fn: (...args: any[]) => any
    ) =>
        (sock.ev as any).on(
            name,
            (...args: any[]) => runWithBot(sock, () => fn(...args))
        );

    on('connection.update', ({ connection }: any) => {
        trackBotConnection(sock, connection);
    });

    const safelyRecord =
        (record: (data: any) => void) =>
        (data: any) => {
            try {
                record(data);
            } catch (error) {
                console.error('[DISPLAY NAME]', error);
            }
        };

    const recordHistory = safelyRecord(rememberHistory);
    const recordSender = safelyRecord(rememberSender);

    on('contacts.upsert', safelyRecord(rememberContacts));

    on(
        'contacts.update',
        safelyRecord(contacts =>
            rememberContacts(contacts, 'update')
        )
    );

    on('lid-mapping.update', safelyRecord(mapping => {
        learnLid(mapping?.lid, mapping?.pn);
        rememberLidMapping(mapping);
    }));

    on('messaging-history.set', recordHistory);

    function resolveGroupPrimary(
        chatId: string
    ): string {
        const primary = getPrimary(chatId);

        if (!primary || isPrimaryBot(sock, primary)) {
            return primary;
        }

        const primarySocket = findActivePrimarySocket(primary);

        if (primarySocket) return primary;

        handoffPrimaryIfInactive(chatId, sock);

        return getPrimary(chatId);
    }

    on('group-participants.update', async (update: any) => {
        try {
            const chatId: string = update?.id || '';
            const action: string = update?.action || '';

            if (!chatId.endsWith('@g.us')) return;

            invalidateGroupCache(chatId);

            rememberGroupParticipants(
                update.participants || []
            );

            if (action !== 'add' && action !== 'remove') return;

            const primary = resolveGroupPrimary(chatId);

            if (primary && !isPrimaryBot(sock, primary)) return;

            const kind: WelcomeKind =
                action === 'add'
                    ? 'welcome'
                    : 'goodbye';

            const config = getWelcomeConfig(chatId, kind);

            if (!config.enabled) return;

            const ids: string[] = (update.participants || [])
                .map((p: any) =>
                    typeof p === 'string'
                        ? p
                        : p?.id || ''
                )
                .filter(Boolean);

            if (!ids.length) return;

            const botIds = [
                sock.user?.id || '',
                (sock.user as any)?.lid || ''
            ]
                .map(decodeJid)
                .filter(Boolean);

            let subject = 'el grupo';
            let members = 0;

            try {
                const metadata = await getGroupMetadata(sock, chatId);

                subject = metadata?.subject || subject;
                members = metadata?.participants?.length || 0;

                rememberGroupParticipants(
                    metadata?.participants || []
                );

            } catch {}

            const template =
                config.message || defaultTemplate(kind);

            const tags = createMentions(
                chatId,
                sock,
                undefined,
                (update.participants || []).filter(
                    (p: any) => p?.id
                )
            );

            for (const id of ids) {
                const original = decodeJid(id);

                const resolved =
                    UserJid(sock, chatId, original) || original;

                const number = normalizeNumber(resolved);

                if (
                    !number ||
                    botIds.includes(original) ||
                    botIds.includes(resolved)
                ) {
                    continue;
                }

                if (
                    isRecentEvent(
                        `${chatId}:${action}:${resolved}`
                    )
                ) {
                    continue;
                }

                const values: Record<string, string> = {
                    user: tags.tag(original),
                    group: subject,
                    members: String(members)
                };

                const text = template.replace(
                    /@(user|group|members)/gi,
                    (_m: string, k: string) =>
                        values[k.toLowerCase()]
                );

                try {
                    if (kind === 'welcome') {
                        await sendWelcome(
                            sock,
                            chatId,
                            [resolved, original],
                            text,
                            tags.ids([original])
                        );

                    } else {
                        await sock.sendMessage(chatId, {
                            text,
                            mentions: tags.ids([original])
                        });
                    }

                } catch (e) {
                    console.error('[WELCOME SEND]:', e);
                }

                if (ids.length > 1) {
                    await new Promise(
                        r => setTimeout(r, 600)
                    );
                }
            }

        } catch (e) {
            console.error('[GROUP PARTICIPANTS ERROR]:', e);
        }
    });

    on('messages.upsert', async ({ messages, type }) => {
        if (!Array.isArray(messages)) return;

        if (type === 'append') {
            recordHistory({ messages });
            return;
        }

        if (type !== 'notify') return;

        for (const rawMsg of messages) {
            try {
                const msgId = rawMsg?.key?.id;

                const jid = rawMsg?.key?.remoteJid || '';

                if (
                    !msgId ||
                    !rawMsg.message ||
                    !jid ||
                    jid === 'status@broadcast' ||
                    jid.endsWith('@broadcast')
                ) {
                    continue;
                }

                if (jid.endsWith('@g.us')) {
                    const primary = resolveGroupPrimary(jid);

                    if (primary && !isPrimaryBot(sock, primary)) {
                        continue;
                    }
                }

                if (isDuplicate(`${socketId(sock)}:${msgId}`)) {
                    continue;
                }

                await learnSenderIdentity(sock, rawMsg);

                recordSender(rawMsg);

                const msg = serialize(sock, rawMsg);

                if (msg) {
                    rememberMentionAddresses(sock, msg);
                }

                if (msg?.isGroup && !rawMsg.key.fromMe) {
                    try {
                        const senderIds = [
                            msg.sender,
                            rawMsg.key.participant,
                            rawMsg.key.participantAlt,
                            rawMsg.key.participantPn
                        ].filter(
                            (jid): jid is string =>
                                typeof jid === 'string' &&
                                Boolean(jid)
                        );

                        if (isGroupUserMuted(msg.from, senderIds)) {
                            try {
                                await sock.sendMessage(msg.from, {
                                    delete: rawMsg.key
                                });

                            } catch (error) {
                                console.error('[MUTE DELETE]:', error);
                            }

                            continue;
                        }

                    } catch (error) {
                        console.error('[MUTE CHECK]:', error);
                    }
                }

                if (msg?.isGroup && !rawMsg.key.fromMe) {
                    countMessage(
                        msg.from,
                        msg.sender,
                        msgId
                    );
                }

                if (!msg?.body) continue;

                const text = msg.body.trim();

                if (!text) continue;

                if (
                    !msg.isGroup &&
                    isPrivateModeEnabled(sock)
                ) {
                    const parsed = extractCommandInfo(text);

                    if (!parsed || parsed.cleanCmd !== 'code') {
                        continue;
                    }
                }

                if (
                    msg.isGroup &&
                    text.toLowerCase() === 'aceptar'
                ) {
                    if (
                        (sock as any).subbotPhone &&
                        isBotMuted(sock, msg.from)
                    ) {
                        continue;
                    }

                    try {
                        if (await handleGachaAccept(sock, msg)) {
                            continue;
                        }

                    } catch (e) {
                        console.error('[GACHA ACCEPT]:', e);
                    }
                }

                const parsed = extractCommandInfo(text) || (
                    msg.isGroup && text.toLowerCase() === 'c' && msg.quoted?.key?.id &&
                    getRoll(msg.from, msg.quoted.key.id)
                        ? { cleanCmd: 'c', usedPrefix: '' }
                        : null
                );

                if (msg.isGroup) {
                    let restriction:
                        ReturnType<typeof getGroupRestriction> = null;

                    let restrictionCheckFailed = false;

                    try {
                        restriction = getGroupRestriction(msg.from);

                    } catch (error) {
                        restrictionCheckFailed = true;

                        console.error(
                            '[GROUP RESTRICTION CHECK]:',
                            error
                        );
                    }

                    if (restrictionCheckFailed) continue;

                    if (restriction) {
                        const ownerManagementCommand =
                            parsed?.cleanCmd === 'gpgus' &&
                            isOwnerPerm(sock, msg, rawMsg);

                        if (!ownerManagementCommand) {
                            if (parsed) {
                                const until =
                                    Number(restriction.until_time) > 0
                                        ? new Date(
                                            Number(restriction.until_time)
                                        ).toLocaleString('es')
                                        : 'permanente';

                                void sock.sendMessage(
                                    msg.from,
                                    {
                                        text: yae(
                                            '𝙶𝚁𝚄𝙿𝙾 𝚁𝙴𝚂𝚃𝚁𝙸𝙽𝙶𝙸𝙳𝙾',
                                            `Yae está restringido en este grupo.\n\nRazón: ${restriction.reason}\nTiempo: ${until}\n\nSi crees que es un error, usa el comando .owner y contacta con el owner.`
                                        )
                                    },
                                    { quoted: msg }
                                ).catch((error: unknown) => {
                                    console.error(
                                        '[GROUP RESTRICTION NOTICE]:',
                                        error
                                    );
                                });
                            }

                            continue;
                        }
                    }
                }

                const allowDownloaderLink = Boolean(
                    parsed &&
                    commandMap.has(parsed.cleanCmd) &&
                    isSupportedDownloaderLink(
                        parsed.cleanCmd,
                        text
                    )
                );

                if (
                    await handleAntilink(
                        sock,
                        msg,
                        rawMsg,
                        text,
                        allowDownloaderLink
                    )
                ) {
                    continue;
                }

                if (!parsed) continue;

                const { cleanCmd, usedPrefix } = parsed;

                const runFn: any =
                    commandMap.get(cleanCmd) ||
                    commandMap.get(`${usedPrefix}${cleanCmd}`);

                if (!runFn) continue;

                if (msg.isGroup && cleanCmd !== 'bot') {
                    let muted = false;

                    try {
                        muted = isBotMuted(sock, msg.from);
                    } catch {}

                    if (muted) continue;
                }

                let start = usedPrefix.length;

                while (
                    start < text.length &&
                    text.charCodeAt(start) === 32
                ) {
                    start++;
                }

                const first = text.indexOf(' ', start);

                const rawArgs =
                    first === -1
                        ? ''
                        : text.slice(first + 1).trim();

                const args =
                    rawArgs
                        ? rawArgs.split(/\s+/)
                        : [];

                let groupMetadata: any = null;
                let participants: any[] = [];
                let groupAdmins: string[] = [];
                let isAdmin = false;
                let isBotAdmin = false;

                const plugin = runFn.plugin || {};

                let adminOnly = false;

                const hasCommandLevelAuthorization = [
                    'bot',
                    'onlyadmin',
                    'modoadmin'
                ].includes(cleanCmd);

                if (msg.isGroup) {
                    try {
                        adminOnly =
                            getSetting(`onlyadmin:${msg.from}`) === '1';
                    } catch {}
                }

                if (
                    msg.isGroup &&
                    (
                        plugin.needsGroupMetadata !== false ||
                        plugin.admin ||
                        plugin.botAdmin ||
                        adminOnly
                    )
                ) {
                    try {
                        groupMetadata = await getGroupMetadata(
                            sock,
                            msg.from
                        );

                        participants =
                            groupMetadata?.participants || [];

                        const adminSet =
                            getAdminSet(participants);

                        groupAdmins = participants
                            .filter(
                                p =>
                                    p.admin === 'admin' ||
                                    p.admin === 'superadmin'
                            )
                            .map(p => p.id);

                        const rawParticipant =
                            rawMsg?.key?.participant ||
                            rawMsg?.participant ||
                            msg.sender ||
                            '';

                        let sender = rawParticipant;

                        try {
                            sender =
                                UserJid(
                                    sock,
                                    msg.from,
                                    sender
                                ) || sender;
                        } catch {}

                        const senderNums = [
                            sender,
                            msg.sender,
                            rawParticipant
                        ]
                            .map(normalizeNumber)
                            .filter(Boolean)
                            .flatMap((n: string) => [
                                n,
                                stripMexOne(n)
                            ]);

                        isAdmin =
                            senderNums.some(n => adminSet.has(n)) ||
                            adminSet.has(rawParticipant) ||
                            adminSet.has(msg.sender);

                        const botNums = [
                            sock.user?.id || '',
                            (sock.user as any)?.lid || ''
                        ]
                            .map(normalizeNumber)
                            .filter(Boolean)
                            .flatMap(n => [
                                n,
                                stripMexOne(n)
                            ]);

                        isBotAdmin = botNums.some(
                            n => adminSet.has(n)
                        );

                    } catch {}
                }

                if (msg.isGroup && participants.length) {
                    msg.sender = UserJid(sock, msg.from, msg.sender);
                    msg.mentionedJid =
                        (msg.mentionedJid || []).map(
                            (jid: string, index: number) => {
                                const raw =
                                    msg.mentionedJidRaw?.[index] ||
                                    jid;

                                const resolved =
                                    UserJid(sock, msg.from, raw) ||
                                    jid;

                                const participant = findParticipant(
                                    participants,
                                    raw,
                                    jid,
                                    resolved
                                );

                                return (
                                    userKey(participant, resolved) ||
                                    jid
                                );
                            }
                        );

                    if (msg.quoted) {
                        const raw =
                            msg.quoted.senderRaw ||
                            msg.quoted.key?.participantRaw ||
                            msg.quoted.sender;

                        const resolved =
                            UserJid(sock, msg.from, raw) ||
                            msg.quoted.sender;

                        const participant = findParticipant(
                            participants,
                            raw,
                            msg.quoted.sender,
                            resolved
                        );

                        if (participant) {
                            msg.quoted.sender = userKey(
                                participant,
                                resolved
                            );
                        }
                    }
                }

                const reqAdmin = Boolean(plugin.admin);
                const reqBotAdmin = Boolean(plugin.botAdmin);
                const reqOwner = Boolean(plugin.owner);

                const owner = isOwnerPerm(
                    sock,
                    msg,
                    rawMsg
                );

                if (
                    msg.isGroup &&
                    !owner &&
                    !isAdmin &&
                    !hasCommandLevelAuthorization
                ) {
                    if (adminOnly) continue;
                }

                if (reqOwner && !owner) {
                    await msg.reply(
                        yae(
                            '𝙰𝙲𝙲𝙴𝚂𝙾 𝙳𝙴𝙽𝙴𝙶𝙰𝙳𝙾',
                            'Este comando solo puede ser usado por el *owner* del bot.'
                        )
                    );

                    continue;
                }

                if (
                    reqAdmin &&
                    (!msg.isGroup || !isAdmin)
                ) {
                    await msg.reply(
                        yae(
                            '𝙰𝙲𝙲𝙴𝚂𝙾 𝙳𝙴𝙽𝙴𝙶𝙰𝙳𝙾',
                            msg.isGroup
                                ? 'Este comando solo puede ser usado por los *administradores* del grupo.'
                                : 'Este comando solo puede usarse dentro de un *grupo*.'
                        )
                    );

                    continue;
                }

                if (
                    reqBotAdmin &&
                    (!msg.isGroup || !isBotAdmin)
                ) {
                    await msg.reply(
                        yae(
                            '𝙰𝙲𝙲𝙴𝚂𝙾 𝙳𝙴𝙽𝙴𝙶𝙰𝙳𝙾',
                            msg.isGroup
                                ? 'El bot necesita ser *administrador* para ejecutar este comando.'
                                : 'Este comando solo puede usarse dentro de un *grupo*.'
                        )
                    );

                    continue;
                }

                const dbHelpers = {
                    getUser: async () => {
                        try {
                            return await getUser(msg.sender);
                        } catch {
                            return null;
                        }
                    },

                    getGroup: async () => {
                        try {
                            return await getGroup(msg.from);
                        } catch {
                            return null;
                        }
                    },

                    updateUser: async (data: any) => {
                        try {
                            return await updateUser(
                                msg.sender,
                                data
                            );
                        } catch {
                            return null;
                        }
                    },

                    incrementCommandCount
                };

                const extra = {
                    text,
                    args,
                    rawArgs,
                    command: cleanCmd,
                    pluginData,
                    groupMetadata,
                    participants,
                    groupAdmins,
                    isAdmin,
                    isBotAdmin,
                    isOwner: owner,
                    invalidateGroupCache
                };

                try {
                    await runFn(
                        sock,
                        msg,
                        extra,
                        dbHelpers,
                        rawMsg
                    );

                } catch (error: any) {
                    if (error?.code === 'YAE_MEDIA_QUEUE_FULL') {
                        void sock.sendMessage(
                            msg.from,
                            {
                                text: yae(
                                    '𝙴𝙽 𝙿𝚁𝙾𝙲𝙴𝚂𝙾',
                                    error.message
                                )
                            },
                            { quoted: msg }
                        ).catch(() => {});

                        continue;
                    }

                    if (
                        error?.output?.statusCode === 401 ||
                        error?.output?.statusCode === 500 ||
                        error?.data === 401
                    ) {
                        invalidateGroupCache(msg.from);

                        void sock.sendMessage(
                            msg.from,
                            {
                                text: yae(
                                    '𝙿𝙴𝚁𝙼𝙸𝚂𝙾𝚂',
                                    'No se pudo realizar la acción porque el bot carece de permisos de administrador.'
                                )
                            },
                            { quoted: msg }
                        ).catch(() => {});

                        continue;
                    }

                    void sock.sendMessage(
                        msg.from,
                        {
                            text: yae(
                                '𝙴𝚁𝚁𝙾𝚁',
                                `Ocurrió un error al ejecutar el comando *${cleanCmd}*.`
                            )
                        },
                        { quoted: msg }
                    ).catch(() => {});
                }

            } catch (err) {
                console.error('[HANDLER ERROR]:', err);
            }
        }
    });
}