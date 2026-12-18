import type { StatementSync } from 'node:sqlite';
import { displayUsername, stripUsernamePrefix, validateUsername } from 'baileys';
import { LRUCache } from 'lru-cache';
import { db } from './database.ts';
import { decodeJid, lidCache, rememberParticipants } from './simple.ts';

type NameHint = { username?: string; notify?: string; pushName?: string; verifiedName?: string; name?: string };

const groupNames = new LRUCache<string, string>({ max: 5000 });
const savedUsernames = new LRUCache<string, string>({ max: 5000 });
const savedAliases = new LRUCache<string, string>({ max: 5000 });
let saveName: StatementSync;
let findName: StatementSync;
let findAddresses: StatementSync;
let saveUsername: StatementSync;
let findUsername: StatementSync;
let saveAlias: StatementSync;
let seedAlias: StatementSync;

const linkedIds = `WITH ids(jid) AS (VALUES (:first), (:second)),
    linked(jid) AS (
        SELECT jid FROM ids
        UNION SELECT a.lid FROM whatsapp_name_aliases a JOIN ids ON a.phone = ids.jid
        UNION SELECT a.phone FROM whatsapp_name_aliases a JOIN ids ON a.lid = ids.jid
        UNION SELECT u.jid FROM users u JOIN ids ON u.lid = ids.jid
        UNION SELECT u.lid FROM users u JOIN ids ON u.jid = ids.jid
    )`;

function cleanName(value: unknown): string {
    if (typeof value !== 'string') return '';
    const text = value.replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ')
        .replace(/\s+/gu, ' ').trim().replace(/^(?:[@＠]\s*)+/u, '');
    const normalized = text.normalize('NFKC');
    if (!normalized || /^[+\p{N}\s().:/-]+$/u.test(normalized) ||
        /@(?:s\.whatsapp\.net|lid|c\.us|g\.us)\b/i.test(normalized) ||
        /^(?:usuario|desconocido|undefined|null)$/i.test(normalized)) return '';
    return Array.from(text).slice(0, 80).join('');
}

function hintedName(hint?: NameHint | string): string {
    if (typeof hint === 'string') return cleanName(hint);
    return cleanName(hint?.notify) || cleanName(hint?.pushName) ||
        cleanName(hint?.verifiedName) || cleanName(hint?.name);
}

function userIds(...values: unknown[]): string[] {
    const ids = new Set<string>();
    for (const value of values) {
        const jid = decodeJid(value);
        if (!jid || !/^\d+@(?:s\.whatsapp\.net|lid)$/.test(jid)) continue;
        ids.add(jid);
    }
    if (![...ids].some(id => id.endsWith('@s.whatsapp.net'))) {
        for (const id of ids) {
            if (id.endsWith('@lid')) {
                const phone = lidCache.get(id.split('@')[0]);
                if (phone) ids.add(phone);
            }
        }
    }
    return [...ids];
}

function usernameOf(value: unknown): string {
    return typeof value === 'string' && validateUsername(value).isValid ? stripUsernamePrefix(value) : '';
}

/** Start with the account's own address, then try its recorded phone/LID aliases. */
export function knownUserAddresses(jid: string): string[] {
    const ids = userIds(jid);
    if (!ids.length) return [jid];
    findAddresses ??= db.prepare(`${linkedIds} SELECT jid FROM linked WHERE jid <> ''`);
    const rows = findAddresses.all({ first: ids[0], second: ids[1] || ids[0] });
    return [...new Set([...ids, ...rows.map(row => String(row.jid))])];
}

function storedUsername(ids: string[]): string | undefined {
    findUsername ??= db.prepare(`${linkedIds}
        SELECT username FROM whatsapp_usernames WHERE jid IN (SELECT jid FROM linked)
        ORDER BY revision DESC LIMIT 1`);
    return findUsername.get({ first: ids[0], second: ids[1] || ids[0] })?.username as string | undefined;
}

function rememberAlias(ids: string[], onlyMissing = false): void {
    const lid = ids.find(id => id.endsWith('@lid'));
    const phone = ids.find(id => id.endsWith('@s.whatsapp.net'));
    if (lid && phone && savedAliases.get(lid) !== phone) {
        if (onlyMissing) {
            seedAlias ??= db.prepare('INSERT OR IGNORE INTO whatsapp_name_aliases (lid, phone) VALUES (?, ?)');
            seedAlias.run(lid, phone);
            return;
        }
        saveAlias ??= db.prepare(`INSERT INTO whatsapp_name_aliases (lid, phone) VALUES (?, ?)
            ON CONFLICT(lid) DO UPDATE SET phone = excluded.phone WHERE phone <> excluded.phone`);
        saveAlias.run(lid, phone);
        savedAliases.set(lid, phone);
    }
}

export function rememberLidMapping(mapping: { lid: string; pn: string }, onlyMissing = false): void {
    rememberAlias(userIds(mapping.lid, mapping.pn), onlyMissing);
}

function rememberUsername(value: unknown, ids: string[], onlyMissing = false): void {
    rememberAlias(ids, onlyMissing);
    // Partial messages omit the field. Only an explicit empty update clears a known username.
    const handle = usernameOf(value);
    if (!ids.length || (!handle && value !== '' && value !== null)) return;
    const previous = storedUsername(ids);
    if ((!handle && previous === undefined) || (onlyMissing && previous !== undefined)) return;
    saveUsername ??= db.prepare('INSERT OR REPLACE INTO whatsapp_usernames (jid, username) VALUES (?, ?)');
    for (const id of ids) {
        if (previous === handle && savedUsernames.get(id) === handle) continue;
        saveUsername.run(id, handle);
        savedUsernames.set(id, handle);
    }
}

function storedNames(ids: string[]) {
    findName ??= db.prepare(`${linkedIds} SELECT
        (SELECT name FROM whatsapp_names WHERE jid IN (SELECT jid FROM linked) ORDER BY rowid DESC LIMIT 1) AS observed,
        (SELECT name FROM users WHERE jid IN (SELECT jid FROM linked) AND name <> '' LIMIT 1) AS profile`);
    return findName.get({ first: ids[0], second: ids[1] || ids[0] });
}

function rememberName(text: string, ids: string[], onlyMissing: boolean): void {
    if (!text || !ids.length) return;
    const row = storedNames(ids);
    if (row?.observed === text || (onlyMissing && (cleanName(row?.observed) || cleanName(row?.profile)))) return;
    // A new rowid identifies the newest observation across linked phone and LID records.
    saveName ??= db.prepare('INSERT OR REPLACE INTO whatsapp_names (jid, name) VALUES (?, ?)');
    saveName.run(ids[0], text);
}

export function rememberMessageName(name: unknown, ...senderIds: unknown[]): void {
    const ids = userIds(...senderIds);
    rememberAlias(ids);
    rememberName(cleanName(name), ids, false);
}

export function rememberSender(msg: any, onlyMissing = false): void {
    const key = msg?.key || {};
    if (key.fromMe) return;
    const remote = decodeJid(key.remoteJid);
    const isGroup = remote.endsWith('@g.us');
    if (!isGroup && !userIds(remote).length) return;
    const ids = isGroup
        ? userIds(msg.sender, key.participant, key.participantAlt, key.participantPn)
        : userIds(msg.sender, key.remoteJid, key.remoteJidAlt);
    rememberUsername(isGroup ? key.participantUsername : key.remoteJidUsername, ids, onlyMissing);
    rememberName(cleanName(msg.pushName) || cleanName(msg.verifiedBizName), ids, onlyMissing);
}

export function rememberContacts(contacts: any[], source: 'live' | 'update' | 'history' = 'live'): void {
    for (const contact of contacts) {
        const ids = userIds(contact.id, contact.lid, contact.phoneNumber);
        rememberUsername(contact.username, ids, source === 'history');
        // contact.name can be a private address-book label.
        rememberName(cleanName(contact.notify) || cleanName(contact.verifiedName), ids, source !== 'live');
    }
}

export function rememberHistory({ contacts = [], messages = [], lidPnMappings = [] }: any): void {
    db.exec('SAVEPOINT yae_display_history');
    try {
        for (const mapping of lidPnMappings) rememberLidMapping(mapping, true);
        rememberContacts(contacts, 'history');
        for (const message of messages) rememberSender(message, true);
    } catch (error) {
        db.exec('ROLLBACK TO yae_display_history');
        throw error;
    } finally {
        db.exec('RELEASE yae_display_history');
    }
}

export function rememberGroupParticipants(participants: any[]): void {
    rememberParticipants(participants);
    for (const p of participants) {
        if (!p || typeof p !== 'object') continue;
        const name = hintedName(p);
        const ids = userIds(p.id, p.lid, p.phoneNumber);
        rememberUsername(p.username, ids);
        if (name) for (const id of ids) groupNames.set(id, name);
    }
}

export function cardPhoneJid(jid: string): string | undefined {
    const address = decodeJid(jid);
    const isPhone = (value: string) => /^[1-9]\d{5,14}@s\.whatsapp\.net$/.test(value);
    if (isPhone(address)) return address;
    if (!address.endsWith('@lid')) return;
    return knownUserAddresses(address).find(isPhone);
}

function identity(jid: string, msg: any, sock: any, hint: NameHint | string | undefined, mode: 'name' | 'handle' | 'text') {
    const ids = userIds(jid);
    if (!ids.length) return mode === 'handle' ? '' : 'Usuario';
    const matches = (...others: unknown[]) => userIds(...others).some(id => ids.includes(id));
    const sender = msg && !msg.key?.fromMe && matches(msg.sender) ? msg : undefined;
    const own = sock?.user && matches(sock.user.id, sock.user.lid) ? sock.user : undefined;
    if (mode !== 'name') {
        const fromMessage = sender?.isGroup ? sender.key?.participantUsername : sender?.key?.remoteJidUsername;
        const handle = usernameOf(fromMessage) || usernameOf(typeof hint === 'object' && hint?.username)
            || usernameOf(own?.username) || storedUsername(ids);
        if (handle) return displayUsername(handle);
        if (mode === 'handle') return '';
    }
    const currentName = cleanName(sender?.pushName) || hintedName(own);
    if (currentName) return currentName;
    const participantName = hintedName(hint);
    if (participantName && typeof hint !== 'string') return participantName;
    const row = storedNames(ids);
    return cleanName(row?.observed) || ids.map(id => groupNames.get(id)).find(Boolean)
        || participantName || cleanName(row?.profile) || 'Usuario';
}

export function userHandle(jid: string, msg?: any, sock?: any, hint?: NameHint | string): string {
    return identity(jid, msg, sock, hint, 'handle');
}

export function cardName(jid: string, msg?: any, sock?: any, hint?: NameHint | string): string {
    return identity(jid, msg, sock, hint, 'name');
}

export function displayUserName(jid: string, msg?: any, sock?: any, hint?: NameHint | string): string {
    return identity(jid, msg, sock, hint, 'text');
}
