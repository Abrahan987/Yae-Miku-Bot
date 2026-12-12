import type { StatementSync } from 'node:sqlite';
import { displayUsername, stripUsernamePrefix, validateUsername } from 'baileys';
import { LRUCache } from 'lru-cache';
import { db } from './database.ts';
import { decodeJid, lidCache, rememberParticipants } from './simple.ts';

type NameHint = { username?: string; notify?: string; pushName?: string; verifiedName?: string; name?: string };

const lastSaved = new LRUCache<string, string>({ max: 5000 });
const groupNames = new LRUCache<string, string>({ max: 5000 });
const savedUsernames = new LRUCache<string, string>({ max: 5000 });
const savedAliases = new LRUCache<string, string>({ max: 5000 });
let saveName: StatementSync;
let findName: StatementSync;
let saveUsername: StatementSync;
let findUsername: StatementSync;
let saveAlias: StatementSync;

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

function storedUsername(ids: string[]): string | undefined {
    findUsername ??= db.prepare(`WITH ids(jid) AS (VALUES (:first), (:second)),
        linked(jid) AS (
            SELECT jid FROM ids
            UNION SELECT a.lid FROM whatsapp_name_aliases a JOIN ids ON a.phone = ids.jid
            UNION SELECT a.phone FROM whatsapp_name_aliases a JOIN ids ON a.lid = ids.jid
            UNION SELECT u.jid FROM users u JOIN ids ON u.lid = ids.jid
            UNION SELECT u.lid FROM users u JOIN ids ON u.jid = ids.jid
        )
        SELECT username FROM whatsapp_usernames WHERE jid IN (SELECT jid FROM linked)
        ORDER BY revision DESC LIMIT 1`);
    return findUsername.get({ first: ids[0], second: ids[1] || ids[0] })?.username as string | undefined;
}

function rememberUsername(value: unknown, ids: string[]): void {
    const lid = ids.find(id => id.endsWith('@lid'));
    const phone = ids.find(id => id.endsWith('@s.whatsapp.net'));
    if (lid && phone && savedAliases.get(lid) !== phone) {
        saveAlias ??= db.prepare(`INSERT INTO whatsapp_name_aliases (lid, phone) VALUES (?, ?)
            ON CONFLICT(lid) DO UPDATE SET phone = excluded.phone WHERE phone <> excluded.phone`);
        saveAlias.run(lid, phone);
        savedAliases.set(lid, phone);
    }
    // Partial messages omit the field. Only an explicit empty update clears a known username.
    const handle = usernameOf(value);
    if (!ids.length || (!handle && value !== '' && value !== null)) return;
    const previous = storedUsername(ids);
    if (!handle && previous === undefined) return;
    saveUsername ??= db.prepare('INSERT OR REPLACE INTO whatsapp_usernames (jid, username) VALUES (?, ?)');
    for (const id of ids) {
        if (previous === handle && savedUsernames.get(id) === handle) continue;
        saveUsername.run(id, handle);
        savedUsernames.set(id, handle);
    }
}

export function rememberMessageName(name: unknown, ...senderIds: unknown[]): void {
    const text = cleanName(name);
    if (!text) return;
    for (const id of userIds(...senderIds)) {
        if (lastSaved.get(id) === text) continue;
        saveName ??= db.prepare(`INSERT INTO whatsapp_names (jid, name) VALUES (?, ?)
            ON CONFLICT(jid) DO UPDATE SET name = excluded.name WHERE name <> excluded.name`);
        saveName.run(id, text);
        lastSaved.set(id, text);
    }
}

export function rememberSender(msg: any): void {
    const key = msg.key || {};
    if (key.fromMe) return;
    const ids = msg.isGroup
        ? userIds(msg.sender, key.participant, key.participantAlt, key.participantPn)
        : userIds(msg.sender, key.remoteJid, key.remoteJidAlt);
    rememberUsername(msg.isGroup ? key.participantUsername : key.remoteJidUsername, ids);
    rememberMessageName(msg.pushName, ...ids);
}

export function rememberContacts(contacts: any[]): void {
    for (const contact of contacts) {
        const ids = userIds(contact.id, contact.lid, contact.phoneNumber);
        rememberUsername(contact.username, ids);
        // contact.name can be a private address-book label.
        rememberMessageName(cleanName(contact.notify) || cleanName(contact.verifiedName), ...ids);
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

/** Complete visible label, including @ only for a real WhatsApp username. */
export function displayUserName(jid: string, msg?: any, sock?: any, hint?: NameHint | string): string {
    const ids = userIds(jid);
    if (!ids.length) return 'Usuario';
    const matches = (...others: unknown[]) => userIds(...others).some(id => ids.includes(id));
    const sender = msg && !msg.key?.fromMe && matches(msg.sender) ? msg : undefined;
    const own = sock?.user && matches(sock.user.id, sock.user.lid) ? sock.user : undefined;
    const fromMessage = sender?.isGroup ? sender.key?.participantUsername : sender?.key?.remoteJidUsername;
    const handle = usernameOf(fromMessage) || usernameOf(typeof hint === 'object' && hint?.username)
        || usernameOf(own?.username) || storedUsername(ids);
    if (handle) return displayUsername(handle);
    const currentName = cleanName(sender?.pushName) || hintedName(own);
    if (currentName) return currentName;
    for (const id of ids) {
        const current = lastSaved.get(id);
        if (current) return current;
    }
    const participantName = hintedName(hint);
    if (participantName && typeof hint !== 'string') return participantName;
    findName ??= db.prepare(`SELECT
        (SELECT name FROM whatsapp_names WHERE jid = ?) AS observed,
        (SELECT n.name FROM users u JOIN whatsapp_names n ON n.jid = u.jid WHERE u.lid = ? LIMIT 1) AS phone_name,
        (SELECT n.name FROM users u JOIN whatsapp_names n ON n.jid = u.lid WHERE u.jid = ? LIMIT 1) AS lid_name,
        (SELECT name FROM users WHERE jid = ?) AS profile,
        (SELECT name FROM users WHERE lid = ? AND name <> '' LIMIT 1) AS linked`);
    for (const id of ids) {
        const row = findName.get(id, id, id, id, id);
        const name = cleanName(row?.observed) || cleanName(row?.phone_name) || cleanName(row?.lid_name)
            || groupNames.get(id) || participantName || cleanName(row?.profile) || cleanName(row?.linked);
        if (name) return name;
    }
    return 'Usuario';
}
