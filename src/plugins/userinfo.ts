import { cardName, cardPhoneJid, userHandle } from '../lib/display-name.ts';
import { createMentions } from '../lib/simple.ts';
import { UserJid } from '#simple';
import { findParticipant } from '../lib/simple.ts';

export const command = ['userinfo', 'info', 'datos'];
export const category = 'utils';
export const description = 'Muestra información de WhatsApp de un usuario (JID, LID, número, foto y estado).';

const num = (x: any): string =>
    String(x || '').split('@')[0].split(':')[0].replace(/[^\d]/g, '');

export default async function (sock: any, msg: any, extra?: any) {
    const raw: string = (msg.mentionedJid || [])[0] || msg.quoted?.sender || msg.sender;

    if (!raw) {
        return msg.reply(
            `🍓 *USERINFO*\n\n` +
            `🪷 Uso:\n` +
            `> ${(global as any).prefix?.[0] || '.'}userinfo @usuario\n` +
            `> O responde a su mensaje\n\n` +
            `ꨄ︎ ${(global as any).nmcreador}`
        );
    }

    try {
        let jid = raw;
        let lid = raw.includes('@lid') ? raw : '';
        let participant;

        // Si estamos en un grupo, buscamos al usuario en los participantes para obtener JID y LID reales.
        if (msg.isGroup) {
            try {
                const participants = extra?.participants ?? (await sock.groupMetadata(msg.from))?.participants;
                let resolved = raw;
                try { resolved = UserJid(sock, msg.from, raw) || raw; } catch {}

                const p = findParticipant(participants || [], raw, resolved);

                if (p) {
                    if (p.phoneNumber) jid = p.phoneNumber;
                    else if (p.id && String(p.id).endsWith('@s.whatsapp.net')) jid = p.id;
                    else if (resolved.endsWith('@s.whatsapp.net')) jid = resolved;

                    if (p.lid) lid = p.lid;
                    else if (p.id && String(p.id).endsWith('@lid')) lid = p.id;

                    participant = p;
                } else if (resolved.endsWith('@s.whatsapp.net')) {
                    jid = resolved;
                }
            } catch {}
        } else {
            try { jid = UserJid(sock, msg.from, raw) || raw; } catch {}
        }

        const phone = cardPhoneJid(jid) || cardPhoneJid(raw);
        const number = phone ? '+' + num(phone) : 'No disponible';
        const jidShow = phone || 'No disponible';
        const lidShow = lid || 'No disponible';
        const target = phone || raw;

        let profileUrl = '';
        try { profileUrl = (await sock.profilePictureUrl(target, 'image')) || ''; } catch {}

        let status = 'Sin estado';
        try {
            const s: any = await sock.fetchStatus(target);
            status = (Array.isArray(s) ? s[0]?.status?.status : s?.status) || 'Sin estado';
        } catch {}

        const tags = createMentions(msg.from, sock, msg, participant ? [participant] : undefined);
        const knownName = cardName(target, msg, sock, participant);
        const text = [
            `${(global as any).namebot}`,
            '',
            '🔍 *INFORMACIÓN DE WHATSAPP*',
            '',
            `📱 *Número:* ${number}`,
            `🆔 *JID:* ${jidShow}`,
            `🔐 *LID:* ${lidShow}`,
            `👤 *Usuario:* ${userHandle(target, msg, sock, participant) || tags.tag(target)}`,
            ...(knownName === 'Usuario' ? [] : [`*Nombre:* ${knownName}`]),
            `📝 *Estado:* ${status}`,
            `📸 *Foto:* ${profileUrl ? 'Disponible' : 'Sin foto'}`,
            '',
            `ꨄ︎ ${(global as any).nmcreador}`
        ].join('\n');

        if (profileUrl) {
            return sock.sendMessage(
                msg.from,
                { image: { url: profileUrl }, caption: text, mentions: tags.ids([target]) },
                { quoted: msg }
            );
        }

        return sock.sendMessage(msg.from, { text, mentions: tags.ids([target]) }, { quoted: msg });
    } catch (error: any) {
        console.error('[USERINFO ERROR]:', error);
        return msg.reply(`🍥 Ocurrió un error al obtener la información del usuario.\n\n📌 ${error?.message || String(error)}`);
    }
}
