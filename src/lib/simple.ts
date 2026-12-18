
import fs from 'fs';
import path from 'path';
import {
    proto,
    getContentType,
    jidDecode,
    downloadContentFromMessage
} from 'baileys';
import { LRUCache } from 'lru-cache';

const missingLidFiles = new LRUCache<string, true>({ max: 2000, ttl: 5000 });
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
    if (lidCache.get(lid) === jid) return;
    missingLidFiles.delete(lid);
    if (!lidCache.has(lid) && lidCache.size >= maxLidCacheSize) {
        const firstKey = lidCache.keys().next().value;

        if (firstKey) {
            lidCache.delete(firstKey);
        }
    }

    lidCache.set(lid, jid);
}

const messageCache = new WeakMap<object, WeakMap<object, any>>();
const contentTypeCache = new WeakMap<object, string | undefined>();
const mediaMessageCache = new WeakMap<object, LRUCache<string, object>>();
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
        cache = new LRUCache<string, object>({ max: MEDIA_MESSAGE_CACHE_LIMIT, ttl: MEDIA_MESSAGE_CACHE_TTL });
        mediaMessageCache.set(sock, cache);
    }

    // Keep only the download reference. A thumbnail or quoted thread can dwarf the media key.
    const media = content[type as string];
    const reference = {
        mediaKey: Buffer.from(media.mediaKey),
        directPath: media.directPath,
        url: media.url,
        fileLength: media.fileLength,
        fileSha256: media.fileSha256 && Buffer.from(media.fileSha256),
        fileEncSha256: media.fileEncSha256 && Buffer.from(media.fileEncSha256)
    };
    cache.set(`${chatJid}:${id}`, { [type as string]: reference });
}

function getCachedMediaMessage(sock: any, chatJid: string, messageId: string): any {
    return mediaMessageCache.get(sock)?.get(`${decodeJid(chatJid)}:${messageId}`);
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

            if (typeof cachedPn === 'string' && /^\d+$/.test(cachedPn)) {
                const resolvedJid =
                    `${cachedPn}@s.whatsapp.net`;

                setLidCache(lidNumber, resolvedJid);

                return resolvedJid;
            }
        } catch {}
    }

    if (!/^\d+$/.test(lidNumber) || missingLidFiles.has(lidNumber)) return cleanJid;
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

                if (typeof phoneStr === 'string' && /^\d+$/.test(phoneStr)) {
                    const resolvedJid =
                        `${phoneStr}@s.whatsapp.net`;

                    setLidCache(lidNumber, resolvedJid);

                    return resolvedJid;
                }
            }
        } catch {}
    }

    missingLidFiles.set(lidNumber, true);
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
    if (!contextInfo?.quotedMessage) {
        return null;
    }

    try {
        const quotedRaw = unwrapMessage(
            contextInfo.quotedMessage
        );

        const quotedType = getCachedContentType(
            quotedRaw
        );

        let quotedMsg = quotedType
            ? quotedRaw[quotedType]
            : null;
        if (!hasMediaDownloadReference(quotedMsg) && contextInfo.stanzaId) {
            const cachedMessage = getCachedMediaMessage(
                sock,
                chatJid,
                String(contextInfo.stanzaId)
            );
            if (cachedMessage) {
                const cachedRaw = unwrapMessage(cachedMessage);
                const cachedType = getCachedContentType(cachedRaw);
                const cachedMedia = cachedType ? cachedRaw[cachedType] : null;
                if (cachedType === quotedType && hasMediaDownloadReference(cachedMedia)) {
                    quotedMsg = { ...quotedMsg, ...cachedMedia };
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
            key: {
                remoteJid: chatJid,
                fromMe: [
                    quotedParticipant,
                    resolvedParticipant
                ].some(
                    (j) => botSet.has(j)
                ),
                id: contextInfo.stanzaId,
                participant: resolvedParticipant,
                participantRaw: quotedParticipant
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

    const perSocket = messageCache.get(sock);
    if (perSocket?.has(m)) return perSocket.get(m);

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
            key.participant || m.participant ||
            (key.fromMe && chat.endsWith('@g.us') ? sock.user?.id : remoteJid)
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

        const cache = perSocket || new WeakMap<object, any>();
        if (!perSocket) messageCache.set(sock, cache);
        cache.set(m, result);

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
