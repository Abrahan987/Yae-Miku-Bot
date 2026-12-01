import { db } from './database.ts';
import { getActiveBotSocket, getActiveBotSockets } from './botcontext.ts';
import type { StatementSync } from 'node:sqlite';

let primarySelect: StatementSync | undefined;

export function getPrimary(groupJid: string): string {
    const row = (primarySelect ??= db.prepare('SELECT botNumber FROM group_primary WHERE groupJid = ?'))
        .get(groupJid) as any;
    return row?.botNumber || '';
}

export function setPrimary(groupJid: string, botNumber: string): void {
    db.prepare(`
        INSERT INTO group_primary (groupJid, botNumber)
        VALUES (?, ?)
        ON CONFLICT(groupJid) DO UPDATE SET botNumber = excluded.botNumber
    `).run(groupJid, botNumber);
}

export function clearPrimary(groupJid: string): void {
    db.prepare('DELETE FROM group_primary WHERE groupJid = ?').run(groupJid);
}

const normalizeBotNumber = (value: unknown): string => {
    let number = String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    if (number.startsWith('521')) number = `52${number.slice(3)}`;
    return number;
};

function socketNumbers(sock: any): Set<string> {
    return new Set(
        [sock?.user?.id, sock?.user?.lid, sock?.subbotPhone]
            .map(normalizeBotNumber)
            .filter(Boolean)
    );
}

export function findActivePrimarySocket(botNumber: string): any | undefined {
    return getActiveBotSocket(botNumber);
}

export function handoffPrimaryIfInactive(groupJid: string, nextBot: any): string {
    const currentPrimary = getPrimary(groupJid);
    if (!currentPrimary) return '';

    if (getActiveBotSocket(currentPrimary)) return '';

    const nextNumber = normalizeBotNumber(nextBot?.user?.id || nextBot?.subbotPhone);
    if (!nextNumber || !getActiveBotSockets().includes(nextBot)) return '';

    setPrimary(groupJid, nextNumber);
    console.log(`[PRIMARY HANDOFF] ${groupJid}: ${currentPrimary} -> ${nextNumber}`);
    return nextNumber;
}

export function isBotInGroup(sock: any, participants: any[]): boolean {
    const botIds = socketNumbers(sock);
    if (!botIds.size) return false;
    return (participants || []).some((participant) =>
        [participant?.id, participant?.lid, participant?.phoneNumber]
            .map(normalizeBotNumber)
            .filter(Boolean)
            .some((id) => botIds.has(id))
    );
}

export function handoffPrimaryIfNotInGroup(
    groupJid: string,
    expectedPrimary: string,
    nextBot: any
): string {
    if (getPrimary(groupJid) !== expectedPrimary) return '';

    const nextNumber = normalizeBotNumber(nextBot?.user?.id || nextBot?.subbotPhone);
    if (!nextNumber || !getActiveBotSockets().includes(nextBot)) return '';

    const result = db.prepare(`
        UPDATE group_primary
        SET botNumber = ?
        WHERE groupJid = ? AND botNumber = ?
    `).run(nextNumber, groupJid, expectedPrimary);
    if (!result.changes) return '';

    console.log(`[PRIMARY HANDOFF] ${groupJid}: ${expectedPrimary} -> ${nextNumber} (primary absent from group)`);
    return nextNumber;
}
