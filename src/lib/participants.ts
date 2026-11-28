import { UserJid, decodeJid, learnLid, rememberParticipants } from '#simple';

export const num = (x: any): string =>
    String(x || '').split('@')[0].split(':')[0].replace(/[^\d]/g, '');

const strip = (n: string): string => (n.startsWith('521') ? '52' + n.slice(3) : n);
const cleanJid = (value: any): string =>
    typeof value === 'string' ? value.replace(/:\d+@/, '@').trim() : '';

function participantJids(participant: any): string[] {
    return [participant?.id, participant?.lid, participant?.phoneNumber]
        .map(cleanJid)
        .filter(Boolean);
}

export function participantIds(p: any): string[] {
    return [p?.id, p?.lid, p?.phoneNumber]
        .map(num)
        .filter(Boolean)
        .flatMap((n) => [n, strip(n)]);
}

export function findParticipant(participants: any[], ...jids: any[]): any {
    const candidates = jids.map(cleanJid).filter(Boolean);
    if (!candidates.length) return null;

    const exact = participants.find((p: any) =>
        participantJids(p).some((id) => candidates.includes(id))
    );
    if (exact) return exact;

    const wanted = jids
        .map((jid) => ({ jid: cleanJid(jid), number: num(jid) }))
        .filter((entry) => entry.jid && entry.number);

    return participants.find((participant: any) =>
        wanted.some(({ jid, number }) => {
            const sameServerIds = participantJids(participant).filter((id) =>
                id.endsWith('@lid') === jid.endsWith('@lid')
            );
            const targetNumbers = [number, strip(number)];
            return sameServerIds.some((id) =>
                targetNumbers.includes(num(id)) ||
                targetNumbers.includes(strip(num(id)))
            );
        })
    ) || null;
}

export const isAdminP = (p: any): boolean => p?.admin === 'admin' || p?.admin === 'superadmin';

/** Clave unica por usuario: siempre el JID de telefono si se conoce, nunca un LID inventado. */
export function userKey(target: any, resolved?: string): string {
    const pn = [target?.phoneNumber, target?.id].find((x) => typeof x === 'string' && x.endsWith('@s.whatsapp.net'));
    if (pn) return cleanJid(pn);
    return cleanJid(target?.id) || cleanJid(resolved);
}

/** Obtiene el usuario objetivo (mencion o mensaje citado) y lo busca en el grupo, soportando LID y numero. */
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
        .map(cleanJid)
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
