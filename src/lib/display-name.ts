import type { StatementSync } from 'node:sqlite';
import { LRUCache } from 'lru-cache';
import { db } from './database.ts';
import { decodeJid, lidCache, rememberParticipants } from './simple.ts';

type NameHint = { notify?: string; pushName?: string; verifiedName?: string; name?: string };

const lastSaved = new LRUCache<string, string>({ max: 5000 });
const groupNames = new LRUCache<string, string>({ max: 5000 });
let saveName: StatementSync;
let findName: StatementSync;

function cleanName(value: unknown): string {
    if (typeof value !== 'string') return '';
    const text = value.replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ')
        .replace(/\s+/gu, ' ').trim().replace(/^@+\s*/u, '');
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
        if (jid.endsWith('@lid')) {
            const phone = lidCache.get(jid.split('@')[0]);
            if (phone) ids.add(phone);
        }
    }
    return [...ids];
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

export function rememberGroupParticipants(participants: any[]): void {
    rememberParticipants(participants);
    for (const p of participants) {
        if (!p || typeof p !== 'object') continue;
        const name = hintedName(p);
        if (name) for (const id of userIds(p.id, p.lid, p.phoneNumber)) groupNames.set(id, name);
    }
}

/** The visible label only. Pass the original JID in the message's mentions array. */
export function displayUserName(jid: string, msg?: any, sock?: any, hint?: NameHint | string): string {
    const ids = userIds(jid);
    if (!ids.length) return 'Usuario';
    const matches = (...others: unknown[]) => userIds(...others).some(id => ids.includes(id));
    if (msg && !msg.key?.fromMe && matches(msg.sender)) {
        const current = cleanName(msg.pushName);
        if (current) return current;
    }
    if (sock?.user && matches(sock.user.id, sock.user.lid)) {
        const ownName = hintedName(sock.user);
        if (ownName) return ownName;
    }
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
