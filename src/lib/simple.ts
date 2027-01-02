
import fs from 'fs';
import path from 'path';
import {
    proto,
    getContentType,
    jidDecode,
    isViewOnceMessage,
    downloadContentFromMessage
} from 'baileys';
import { LRUCache } from 'lru-cache';

const sessionDirs = (): string[] => {
    const dirs = [path.join(process.cwd(), 'sessions')];
    const subsDir = path.join(process.cwd(), 'subs');

    try {
        for (const d of fs.readdirSync(subsDir)) {
            dirs.push(path.join(subsDir, d));
        }
    } catch {}

    return dirs;
};

const maxLidCacheSize = 5000;

export const lidCache = new Map<string, string>();

function setLidCache(lid: string, jid: string): void {
    if (lidCache.size >= maxLidCacheSize) {
        const firstKey = lidCache.keys().next().value;

        if (firstKey) {
            lidCache.delete(firstKey);
        }
    }

    lidCache.set(lid, jid);
}

const messageCache = new WeakMap<object, any>();
const contentTypeCache = new WeakMap<object, string | undefined>();
const mediaMessageCache = new WeakMap<object, Map<string, { message: any; expiresAt: number }>>();
const MEDIA_MESSAGE_CACHE_LIMIT = 500;
const MEDIA_MESSAGE_CACHE_TTL = 60 * 60 * 1000;

export function rememberParticipants(participants: any[]): void {
    for (const p of participants || []) {
        const ids = [
            p?.id,
            p?.lid,
            p?.phoneNumber
        ].filter(
            (x) => typeof x === 'string'
        ) as string[];

        const pn = ids.find(
            (x) => x.endsWith('@s.whatsapp.net')
        );

        if (!pn) continue;

        for (const x of ids) {
            const m = x.match(/^([^@:]+)(?::\d+)?@lid$/);

            if (m) {
                setLidCache(m[1], decodeJid(pn));
            }
        }
    }
}

export function learnLid(a: any, b: any): void {
    const ids = [a, b].filter(
        (x) => typeof x === 'string'
    ) as string[];

    const pn = ids.find(
        (x) => x.endsWith('@s.whatsapp.net')
    );

    if (!pn) return;

    for (const x of ids) {
        const m = x.match(/^([^@:]+)(?::\d+)?@lid$/);

        if (m) {
            setLidCache(m[1], decodeJid(pn));
        }
    }
}

export const decodeJid = (jid: any): string => {
    if (!jid || typeof jid !== 'string') {
        return '';
    }

    if (jid.includes(':')) {
        const decoded = jidDecode(jid);

        return decoded?.user && decoded?.server
            ? `${decoded.user}@${decoded.server}`
            : jid.split(':')[0] + '@' +
              (jid.split('@')[1] || 's.whatsapp.net');
    }

    return jid;
};

function getCachedContentType(
    rawMsg: any
): string | undefined {
    if (!rawMsg || typeof rawMsg !== 'object') {
        return undefined;
    }

    if (contentTypeCache.has(rawMsg)) {
        return contentTypeCache.get(rawMsg);
    }

    const type = getContentType(rawMsg);

    contentTypeCache.set(rawMsg, type);

    return type;
}

function unwrapMessage(message: any): any {
    if (!message || typeof message !== 'object') {
        return message;
    }

    let raw = message;
    const wrappers = [
        'ephemeralMessage',
        'viewOnceMessage',
        'viewOnceMessageV2',
        'viewOnceMessageV2Extension',
        'documentWithCaptionMessage'
    ];
    let previous: any;
    do {
        previous = raw;
        for (const wrapper of wrappers) {
            if (raw?.[wrapper]?.message) {
                raw = raw[wrapper].message;
                break;
            }
        }
    } while (raw && raw !== previous);

    return raw;
}

function hasMediaDownloadReference(media: any): boolean {
    return Boolean(
        media?.mediaKey &&
        (typeof media.directPath === 'string' && media.directPath ||
            typeof media.url === 'string' && media.url)
    );
}

function rememberMediaMessage(sock: any, message: any): void {
    const key = message?.key;
    const id = key?.id;
    const chatJid = decodeJid(key?.remoteJid || '');
    if (!sock || !id || !chatJid) return;

    const content = unwrapMessage(message.message);
    const type = getCachedContentType(content);
    if (!['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'].includes(type || '')) return;
    if (!hasMediaDownloadReference(content[type as string])) return;

    let cache = mediaMessageCache.get(sock);
    if (!cache) {
        cache = new Map();
        mediaMessageCache.set(sock, cache);
    }

    const now = Date.now();
    for (const [cacheKey, entry] of cache) {
        if (entry.expiresAt <= now) cache.delete(cacheKey);
    }

    const cacheKey = `${chatJid}:${id}`;
    cache.delete(cacheKey);
    cache.set(cacheKey, { message: message.message, expiresAt: now + MEDIA_MESSAGE_CACHE_TTL });
    while (cache.size > MEDIA_MESSAGE_CACHE_LIMIT) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
        else break;
    }
}

function getCachedMediaMessage(sock: any, chatJid: string, messageId: string): any {
    const cache = sock && mediaMessageCache.get(sock);
    const cacheKey = `${decodeJid(chatJid)}:${messageId}`;
    const entry = cache?.get(cacheKey);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
        cache?.delete(cacheKey);
        return null;
    }
    cache!.delete(cacheKey);
    cache!.set(cacheKey, entry);
    return entry.message;
}

function extractMessageBody(
    rawMsg: any,
    msgContent: any
): string {
    if (!rawMsg) return '';

    let interactiveId = '';

    const paramsJson =
        msgContent?.nativeFlowResponseMessage?.paramsJson ||
        rawMsg?.interactiveResponseMessage
            ?.nativeFlowResponseMessage?.paramsJson;

    if (typeof paramsJson === 'string') {
        try {
            const parsed = JSON.parse(paramsJson);

            interactiveId =
                typeof parsed?.id === 'string'
                    ? parsed.id
                    : typeof parsed?.selectedId === 'string'
                        ? parsed.selectedId
                        : typeof parsed?.selectedRowId === 'string'
                            ? parsed.selectedRowId
                            : '';
        } catch {}
    }

    return (
        rawMsg.conversation ||
        msgContent?.text ||
        msgContent?.caption ||
        msgContent?.selectedButtonId ||
        msgContent?.singleSelectReply?.selectedRowId ||
        msgContent?.selectedId ||
        interactiveId ||
        ''
    );
}

export const UserJid = (
    sock: any,
    chat?: string,
    jid?: string
): string => {
    const targetJid = jid || chat;

    if (!targetJid || typeof targetJid !== 'string') {
        return '';
    }

    const cleanJid = decodeJid(targetJid);

    if (
        cleanJid.endsWith('@s.whatsapp.net') ||
        cleanJid.endsWith('@g.us')
    ) {
        return cleanJid;
    }

    const lidMatch = cleanJid.match(
        /^([^@:]+)(?::\d+)?@lid$/
    );

    if (!lidMatch) {
        return cleanJid;
    }

    const lidNumber = lidMatch[1];

    if (lidCache.has(lidNumber)) {
        return lidCache.get(lidNumber)!;
    }

    if (sock?.signalRepository?.lidMapping) {
        try {
            const cachedPn =
                sock.signalRepository.lidMapping
                    .mappingCache?.get(`lid:${lidNumber}`);

            if (cachedPn) {
                const resolvedJid =
                    `${cachedPn}@s.whatsapp.net`;

                setLidCache(lidNumber, resolvedJid);

                return resolvedJid;
            }
        } catch {}
    }

    for (const dir of sessionDirs()) {
        const mappingFile = path.join(
            dir,
            `lid-mapping-${lidNumber}_reverse.json`
        );

        try {
            if (fs.existsSync(mappingFile)) {
                const phoneStr = JSON.parse(
                    fs.readFileSync(mappingFile, 'utf-8')
                );

                if (phoneStr) {
                    const resolvedJid =
                        `${phoneStr}@s.whatsapp.net`;

                    setLidCache(lidNumber, resolvedJid);

                    return resolvedJid;
                }
            }
        } catch {}
    }

    return cleanJid;
};

async function downloadMedia(
    media: any,
    msgType: string
): Promise<Buffer | null> {
    if (!media || !msgType) {
        return null;
    }

    if (!hasMediaDownloadReference(media)) return null;

    try {
        const stream = await downloadContentFromMessage(
            media as any,
            msgType.replace('Message', '') as any
        );

        const chunks: Buffer[] = [];

        for await (const chunk of stream) {
            chunks.push(chunk);
        }

        return Buffer.concat(chunks);
    } catch (downloadError) {
        console.error(
            '[SERIALIZE ERROR]:',
            downloadError
        );

        return null;
    }
}

function processQuotedMessage(
    sock: any,
    chatJid: string,
    contextInfo: any
): any {
    if (!contextInfo?.quotedMessage && !contextInfo?.stanzaId) {
        return null;
    }

    try {
        let viewOnce = isViewOnceMessage(contextInfo.quotedMessage);
        const quotedRaw = unwrapMessage(
            contextInfo.quotedMessage || {}
        );

        let quotedType = getCachedContentType(
            quotedRaw
        );

        let quotedMsg = quotedType
            ? quotedRaw[quotedType]
            : null;
        const archivedMessage = contextInfo.stanzaId
            ? sock.getViewOnceMessage?.(chatJid, String(contextInfo.stanzaId))
            : undefined;
        if (archivedMessage) {
            viewOnce ||= isViewOnceMessage(archivedMessage.message);
        }
        if (!hasMediaDownloadReference(quotedMsg) && contextInfo.stanzaId) {
            const cachedMessage = getCachedMediaMessage(
                sock,
                chatJid,
                String(contextInfo.stanzaId)
            );
            const messageContent = cachedMessage || archivedMessage?.message;
            if (messageContent) {
                viewOnce ||= isViewOnceMessage(messageContent);
                const cachedRaw = unwrapMessage(messageContent);
                const cachedType = getCachedContentType(cachedRaw);
                const cachedMedia = cachedType ? cachedRaw[cachedType] : null;
                if ((!quotedType || cachedType === quotedType) && hasMediaDownloadReference(cachedMedia)) {
                    quotedType = cachedType;
                    quotedMsg = cachedMedia;
                }
            }
        }

        const quotedBody =
            quotedRaw?.conversation ||
            quotedMsg?.text ||
            quotedMsg?.caption ||
            '';

        const quotedParticipant = decodeJid(
            contextInfo.participant || ''
        );

        const resolvedParticipant = UserJid(
            sock,
            chatJid,
            quotedParticipant
        );

        const botJids = [
            sock.user?.id,
            sock.user?.lid
        ].map(decodeJid).filter(Boolean);

        const botSet = new Set([
            ...botJids,
            ...botJids.map(
                (j) => UserJid(sock, chatJid, j)
            )
        ]);

        return {
            type: quotedType,
            msg: quotedMsg,
            viewOnce,
            key: {
                ...(archivedMessage?.key || {}),
                remoteJid: archivedMessage?.key?.remoteJid || chatJid,
                fromMe: archivedMessage?.key?.fromMe ?? [
                    quotedParticipant,
                    resolvedParticipant
                ].some(
                    (j) => botSet.has(j)
                ),
                id: archivedMessage?.key?.id || contextInfo.stanzaId,
                participant: archivedMessage?.key?.participant || resolvedParticipant,
                participantRaw: quotedParticipant || archivedMessage?.key?.participant
            },
            sender: resolvedParticipant,
            senderRaw: quotedParticipant,
            body: quotedBody,
            mentionedJidRaw: (
                (contextInfo.mentionedJid || []) as string[]
            ).map(decodeJid),
            mentionedJid: (
                (contextInfo.mentionedJid || []) as string[]
            ).map(
                (j) => UserJid(sock, chatJid, j) || j
            ),
            download: (): Promise<Buffer | null> =>
                downloadMedia(
                    quotedMsg,
                    quotedType || ''
                )
        };
    } catch (error) {
        console.error(
            '[SERIALIZE ERROR]:',
            error
        );

        return null;
    }
}

export function serialize(
    sock: any,
    m: proto.IWebMessageInfo
): any {
    if (
        !m ||
        typeof m !== 'object' ||
        !m.message
    ) {
        return null;
    }

    if (messageCache.has(m)) {
        return messageCache.get(m);
    }

    try {
        rememberMediaMessage(sock, m);
        const rawMsg = unwrapMessage(m.message);

        const msgType = getCachedContentType(
            rawMsg
        );

        if (!msgType) {
            return null;
        }

        const msg = rawMsg[msgType];

        const body = extractMessageBody(
            rawMsg,
            msg
        );

        const key = m.key || {};

        const remoteJid = decodeJid(
            key.remoteJid || ''
        );

        const chat = UserJid(
            sock,
            remoteJid
        );

        const rawSender = decodeJid(
            key.participant || remoteJid
        );

        const sender = UserJid(
            sock,
            chat,
            rawSender
        );

        const isGroup = chat.endsWith('@g.us');
        const isBot = !!key.fromMe;

        const contextInfo =
            msg?.contextInfo ||
            rawMsg?.contextInfo;

        const quoted = processQuotedMessage(
            sock,
            chat,
            contextInfo
        );

        const mentionedJid = (
            (contextInfo?.mentionedJid || []) as string[]
        ).map(
            (j) => UserJid(sock, chat, j) || j
        );

        const result = {
            ...m,
            type: msgType,
            body,
            chat,
            sender,
            from: chat,
            isGroup,
            isBot,
            quoted,
            mentionedJid,
            mentionedJidRaw: (
                (contextInfo?.mentionedJid || []) as string[]
            ).map(decodeJid),
            pushName: m.pushName || 'Usuario',
            reply: (text: string) => {
                if (!chat) {
                    console.error(
                        '[SERIALIZE ERROR]: Chat JID missing'
                    );

                    return Promise.reject(
                        new Error('Chat JID missing')
                    );
                }

                return sock.sendMessage(
                    chat,
                    { text },
                    { quoted: m }
                );
            },
            download: (): Promise<Buffer | null> =>
                downloadMedia(
                    msg,
                    msgType
                )
        };

        messageCache.set(m, result);

        return result;
    } catch (error) {
        console.error(
            '[SERIALIZE ERROR]:',
            error
        );

        return null;
    }
}

const num = (x: any): string =>
    String(x || '').split('@')[0].split(':')[0].replace(/[^\d]/g, '');

const stripParticipantPrefix = (number: string): string =>
    number.startsWith('521') ? `52${number.slice(3)}` : number;

const cleanParticipantJid = (value: any): string =>
    typeof value === 'string' ? value.replace(/:\d+@/, '@').trim() : '';

function participantJids(participant: any): string[] {
    return [participant?.id, participant?.lid, participant?.phoneNumber]
        .map(cleanParticipantJid)
        .filter(Boolean);
}

export function participantIds(participant: any): string[] {
    return [participant?.id, participant?.lid, participant?.phoneNumber]
        .map(num)
        .filter(Boolean)
        .flatMap((number) => [number, stripParticipantPrefix(number)]);
}

export function findParticipant(participants: any[], ...jids: any[]): any {
    const candidates = jids.map(cleanParticipantJid).filter(Boolean);
    if (!candidates.length) return null;

    const exact = participants.find((participant: any) =>
        participantJids(participant).some((id) => candidates.includes(id))
    );
    if (exact) return exact;

    const wanted = jids
        .map((jid) => ({ jid: cleanParticipantJid(jid), number: num(jid) }))
        .filter((entry) => entry.jid && entry.number);

    return participants.find((participant: any) =>
        wanted.some(({ jid, number }) => {
            const sameServerIds = participantJids(participant).filter((id) =>
                id.endsWith('@lid') === jid.endsWith('@lid')
            );
            const targetNumbers = [number, stripParticipantPrefix(number)];
            return sameServerIds.some((id) =>
                targetNumbers.includes(num(id)) ||
                targetNumbers.includes(stripParticipantPrefix(num(id)))
            );
        })
    ) || null;
}

export const isAdminP = (participant: any): boolean =>
    participant?.admin === 'admin' || participant?.admin === 'superadmin';

/** Returns the phone JID when known; otherwise preserves the participant's actual ID. */
export function userKey(target: any, resolved?: string): string {
    const phoneJid = [target?.phoneNumber, target?.id].find(
        (value) => typeof value === 'string' && value.endsWith('@s.whatsapp.net')
    );
    if (phoneJid) return cleanParticipantJid(phoneJid);
    return cleanParticipantJid(target?.id) || cleanParticipantJid(resolved);
}

/** Resolves the mentioned or quoted participant against group metadata, including LID aliases. */
export async function resolveTarget(
    sock: any,
    msg: any,
    chatId: string,
    knownParticipants?: any[]
) {
    const mentionCandidates = [
        ...(Array.isArray(msg.mentionedJidRaw) ? msg.mentionedJidRaw : []),
        ...(Array.isArray(msg.mentionedJid) ? msg.mentionedJid : []),
        ...(Array.isArray(msg.quoted?.mentionedJidRaw) ? msg.quoted.mentionedJidRaw : []),
        ...(Array.isArray(msg.quoted?.mentionedJid) ? msg.quoted.mentionedJid : [])
    ];
    const quotedCandidates = [
        msg.quoted?.senderRaw,
        msg.quoted?.key?.participantRaw,
        msg.quoted?.sender,
        msg.quoted?.key?.participant
    ];
    const candidates = [...mentionCandidates, ...quotedCandidates]
        .map(cleanParticipantJid)
        .filter((jid, index, all) => jid && all.indexOf(jid) === index);
    const raw = candidates[0] || '';
    if (!raw) return { raw: '', resolved: '', target: null as any, participants: [] as any[], key: '' };

    let resolved = raw;
    try { resolved = UserJid(sock, chatId, raw) || raw; } catch {}

    let participants = knownParticipants;
    if ((!Array.isArray(participants) || participants.length === 0) && msg.isGroup) {
        const metadata = await sock.groupMetadata(chatId);
        participants = metadata?.participants || [];
    }
    if (!Array.isArray(participants)) participants = [];
    rememberParticipants(participants);
    let target = findParticipant(
        participants,
        ...candidates,
        resolved,
        msg.quoted?.key?.participant
    );

    if (!target && raw.endsWith('@lid')) {
        const lidMapping = sock?.signalRepository?.lidMapping;
        if (typeof lidMapping?.getPNForLID === 'function') {
            try {
                const phoneJid = await lidMapping.getPNForLID(raw);
                if (phoneJid) {
                    resolved = decodeJid(phoneJid) || phoneJid;
                    learnLid(raw, resolved);
                    target = findParticipant(participants, raw, resolved, ...candidates);
                }
            } catch (error) {
                console.error('[LID TARGET RESOLUTION]:', error);
            }
        }
    }

    const key = userKey(target, target ? '' : resolved);
    return { raw, resolved, target, participants, key };
}

type MentionMember = { id?: string; lid?: string; phoneNumber?: string };
type RosterSource = (chatId: string) => MentionMember[] | undefined;
const rosterSources = new WeakMap<object, RosterSource>();
const indexedRosters = new WeakMap<MentionMember[], Map<string, string>>();
const observedAddresses = new WeakMap<object, LRUCache<string, string>>();

/** Reads the handler's group metadata cache, including for delayed game messages. */
export function setMentionRosterSource(sock: object, source: RosterSource): void {
    rosterSources.set(sock, source);
}

export function rememberMentionAddresses(sock: object, msg: any): void {
    if (!msg?.isGroup || !msg.from?.endsWith('@g.us')) return;
    const addresses = messageAddresses(msg);
    if (!addresses.size) return;
    let cache = observedAddresses.get(sock);
    if (!cache) {
        cache = new LRUCache({ max: 5000 });
        observedAddresses.set(sock, cache);
    }
    for (const [alias, original] of addresses) {
        if (alias === original) continue;
        cache.set(`${msg.from}/${alias}`, original);
        cache.set(`${msg.from}/${original}`, original);
    }
}

function personId(value: unknown): string {
    const id = decodeJid(value).replace(/@c\.us$/, '@s.whatsapp.net');
    return /^\d+@(?:lid|s\.whatsapp\.net|hosted|hosted\.lid)$/.test(id) ? id : '';
}

function rosterIndex(members: MentionMember[]): Map<string, string> {
    const cached = indexedRosters.get(members);
    if (cached) return cached;
    const index = new Map<string, string>();
    for (const member of members) {
        const id = personId(member?.id);
        if (!id) continue;
        for (const value of [member.lid, member.phoneNumber]) {
            const alias = personId(value);
            if (!alias) continue;
            const previous = index.get(alias);
            index.set(alias, previous === undefined || previous === id ? id : '');
        }
    }
    for (const member of members) {
        const id = personId(member?.id);
        if (id) index.set(id, id);
    }
    indexedRosters.set(members, index);
    return index;
}

function messageAddresses(msg: any): Map<string, string> {
    const addresses = new Map<string, string>();
    function add(raw: unknown, ...aliases: unknown[]) {
        const id = personId(raw);
        if (!id) return;
        for (const value of [id, ...aliases]) {
            const alias = personId(value);
            if (alias) addresses.set(alias, id);
        }
    }
    add(msg.key?.participant, msg.key?.participantAlt, msg.sender);
    add(msg.quoted?.senderRaw || msg.quoted?.key?.participantRaw, msg.quoted?.sender);
    msg.mentionedJidRaw?.forEach((raw: string, index: number) => add(raw, msg.mentionedJid?.[index]));
    return addresses;
}

/** Keeps the inline @token and WhatsApp's mentionedJid aligned to the same participant. */
export function createMentions(
    chatId: string,
    sock?: any,
    msg?: any,
    participants?: MentionMember[]
) {
    const inGroup = chatId?.endsWith('@g.us');
    const roster = inGroup ? participants || (sock && rosterSources.get(sock)?.(chatId)) : undefined;
    const members = roster ? rosterIndex(roster) : undefined;
    const raw = inGroup && msg && (!msg.from || msg.from === chatId) ? messageAddresses(msg) : undefined;
    const known = inGroup && sock ? observedAddresses.get(sock) : undefined;
    function address(value: unknown): string {
        const id = personId(value);
        const original = raw?.get(id);
        return members?.get(id) || (original && members?.get(original)) || original || known?.get(`${chatId}/${id}`) || id;
    }
    return {
        tag(value: string): string {
            const id = address(value);
            return id ? `@${id.slice(0, id.indexOf('@'))}` : 'Usuario';
        },
        ids(values: readonly string[]): string[] {
            return [...new Set(values.map(address).filter(Boolean))];
        }
    };
}

export function nativeTag(jid: string, chatId: string, sock?: any, msg?: any): string {
    return createMentions(chatId, sock, msg).tag(jid);
}

export function nativeIds(jids: readonly string[], chatId: string, sock?: any, msg?: any): string[] {
    return createMentions(chatId, sock, msg).ids(jids);
}

const mentionFixed = new WeakSet<object>();

/** Alinea los @numero del texto con los participantes del grupo para que no salga el LID suelto. */
export function installMentionFix(sock: any): void {
    if (mentionFixed.has(sock)) return;
    mentionFixed.add(sock);
    const send = sock.sendMessage.bind(sock);

    sock.sendMessage = (chatId: string, content: any, options?: any) => {
        const field = typeof content?.text === 'string' ? 'text'
            : typeof content?.caption === 'string' ? 'caption' : '';
        if (!field || !chatId?.endsWith('@g.us')) return send(chatId, content, options);

        if (!content.mentions?.length && !/@\d{5,20}\b/.test(content[field])) {
            return send(chatId, content, options);
        }
        const tags = createMentions(chatId, sock);
        const members = new Set((rosterSources.get(sock)?.(chatId) || []).flatMap(m => [m.id, m.lid, m.phoneNumber].map(personId)));
        const original: string[] = content.mentions || [];
        const mentions = new Set(tags.ids(original));

        const value = content[field].replace(/@(\d{5,20})\b/g, (match: string, num: string) => {
            const jid = original.find(id => id.split('@')[0].split(':')[0] === num) ||
                [`${num}@lid`, `${num}@s.whatsapp.net`].find(id => members.has(id));
            const fixed = jid && tags.ids([jid])[0];
            if (!fixed) return match;
            mentions.add(fixed);
            return `@${fixed.split('@')[0]}`;
        });

        return send(chatId, { ...content, [field]: value, ...(mentions.size ? { mentions: [...mentions] } : {}) }, options);
    };
}
