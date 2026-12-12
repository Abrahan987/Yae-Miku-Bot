import { decodeJid } from './simple.ts';
import { LRUCache } from 'lru-cache';

type Member = { id?: string; lid?: string; phoneNumber?: string };
type RosterSource = (chatId: string) => Member[] | undefined;
const rosterSources = new WeakMap<object, RosterSource>();
const indexedRosters = new WeakMap<Member[], Map<string, string>>();
const observedAddresses = new WeakMap<object, LRUCache<string, string>>();

/** Read from the handler's existing group metadata cache, including for delayed game messages. */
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
        cache.set(msg.from + '/' + alias, original);
        cache.set(msg.from + '/' + original, original);
    }
}

function personId(value: unknown): string {
    const id = decodeJid(value).replace(/@c\.us$/, '@s.whatsapp.net');
    return /^\d+@(?:lid|s\.whatsapp\.net|hosted|hosted\.lid)$/.test(id) ? id : '';
}

function rosterIndex(members: Member[]): Map<string, string> {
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
    // Exact member addresses take precedence over aliases, even if their digits coincide.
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
    msg.mentionedJidRaw?.forEach((raw: string, i: number) => add(raw, msg.mentionedJid?.[i]));
    return addresses;
}

/** WhatsApp needs the same participant in the inline @token and in mentionedJid. */
export function createMentions(chatId: string, sock?: any, msg?: any, participants?: Member[]) {
    const inGroup = chatId?.endsWith('@g.us');
    const roster = inGroup ? participants || (sock && rosterSources.get(sock)?.(chatId)) : undefined;
    const members = roster ? rosterIndex(roster) : undefined;
    const raw = inGroup && msg && (!msg.from || msg.from === chatId) ? messageAddresses(msg) : undefined;
    const known = inGroup && sock ? observedAddresses.get(sock) : undefined;
    function address(value: unknown): string {
        const id = personId(value);
        const original = raw?.get(id);
        return members?.get(id) || (original && members?.get(original)) || original || known?.get(chatId + '/' + id) || id;
    }
    return {
        tag(value: string): string {
            const id = address(value);
            return id ? '@' + id.slice(0, id.indexOf('@')) : 'Usuario';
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
