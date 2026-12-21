import { LRUCache } from 'lru-cache';
import { deleteSetting, getSetting, setSetting } from '#db';
import { decodeJid, lidCache } from '#simple';

type RequestEvent = {
    id: string;
    action: string;
    participant?: string;
    participantPn?: string;
    author?: string;
    authorPn?: string;
};

const recent = new LRUCache<string, true>({ max: 2000, ttl: 15000 });
const pending = new Set<string>();
const setting = (group: string) => `autoaceptar:${group}`;
const validPrefix = /^[1-9]\d{0,2}$/;

export function getJoinFilter(group: string): string[] | null {
    const value = getSetting(setting(group));
    if (!value) return null;
    const prefixes = value.split(',');
    return prefixes.every(p => validPrefix.test(p)) ? prefixes : null;
}

export function setJoinFilter(group: string, extra: string[] | null): boolean {
    if (!extra) {
        deleteSetting(setting(group));
        return true;
    }
    const codes = extra.map(p => p.replace(/^\+/, ''));
    const prefixes = new Set(['212', ...codes]);
    if (prefixes.size > 4 || !codes.every(p => validPrefix.test(p))) return false;
    setSetting(setting(group), [...prefixes].join(','));
    return true;
}

function phoneJid(value?: string): string {
    if (!value) return '';
    const match = /^\+?([1-9]\d{5,14})(?::\d+)?(?:@s\.whatsapp\.net)?$/.exec(value);
    return match ? `${match[1]}@s.whatsapp.net` : '';
}

async function applicant(sock: any, event: RequestEvent) {
    const jid = decodeJid(event.participant);
    const pn = phoneJid(event.participantPn);
    if (!jid) return pn ? { jid: pn, phone: pn } : null;
    if (jid.endsWith('@s.whatsapp.net')) {
        const phone = phoneJid(jid);
        return phone && (!pn || pn === phone) ? { jid, phone } : null;
    }
    if (!/^\d+@lid$/.test(jid)) return null;

    if (pn) {
        if (event.author && decodeJid(event.author) !== jid && phoneJid(event.authorPn) === pn) return null;
        return { jid, phone: pn };
    }

    const mapped = lidCache.get(jid.split('@')[0]) ||
        await sock.signalRepository?.lidMapping?.getPNForLID?.(jid);
    const phone = phoneJid(mapped);
    return phone ? { jid, phone } : null;
}

export async function handleJoinRequest(
    sock: any,
    event: RequestEvent,
    canAct: (group: string) => Promise<boolean>,
    stillEnabled: (group: string) => boolean
) {
    const group = event?.id;
    if (event?.action !== 'created' || !group?.endsWith('@g.us') || !getJoinFilter(group)) return;
    if (!await canAct(group)) return;
    const target = await applicant(sock, event);
    if (!target) return;

    const key = `${group}:${target.phone}`;
    if (pending.has(key) || recent.has(key) || pending.size >= 256) return;
    const filter = getJoinFilter(group);
    if (!filter || !stillEnabled(group)) return;
    const action = filter.some(code => target.phone.startsWith(code)) ? 'reject' : 'approve';
    pending.add(key);
    try {
        const result = await sock.groupRequestParticipantsUpdate(group, [target.jid], action);
        if (String(result?.[0]?.status) === '200') recent.set(key, true);
        else console.warn('[AUTOACEPTAR] Solicitud sin confirmar', result?.[0]?.status ?? '-');
    } finally {
        pending.delete(key);
    }
}
