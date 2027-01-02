import { createMentions, decodeJid, resolveTarget } from '#simple';
import { deco } from '../lib/perms.ts';

const LEADING_MENTION_RE = /^\s*@(\d{5,16})\s*/;

export const command = ['fk', 'fakerespuesta'];
export const category = 'fun';
export const description = 'Publica una simulación transparente de un mensaje ficticio.';
export const needsGroupMetadata = false;

export default async function (sock: any, msg: any, extra: any) {
    const chatId = msg.from || msg.chat;
    const prefix = (global as any).prefix?.[0] || '.';
    let text = String(extra?.rawArgs ?? extra?.args?.join(' ') ?? '').trim();

    if (!text) {
        return msg.reply(deco(
            '𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈',
            `🪷 Uso:\n> ${prefix}fk @usuario texto falso`
        ));
    }

    let targetJid = '';
    const leadingMention = text.match(LEADING_MENTION_RE);
    if (leadingMention) {
        const mentioned = (msg.mentionedJidRaw || msg.mentionedJid || [])
            .map((jid: string) => decodeJid(jid))
            .find((jid: string) => jid.split('@')[0].split(':')[0] === leadingMention[1]);
        targetJid = mentioned || `${leadingMention[1]}@s.whatsapp.net`;
        text = text.slice(leadingMention[0].length).trim();
    } else {
        const resolved = await resolveTarget(sock, msg, chatId, extra?.participants);
        targetJid = resolved.key || resolved.resolved || '';
    }

    if (!targetJid) {
        return msg.reply(deco(
            '𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈',
            `🪷 Menciona al usuario o responde a su mensaje.\n> ${prefix}fk @usuario texto falso`
        ));
    }

    if (!text) {
        return msg.reply(deco(
            '𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈',
            `🪷 Escribe el texto que aparecerá en la cita ficticia.\n> ${prefix}fk @usuario texto falso`
        ));
    }

    const mentions = createMentions(chatId, sock, msg, extra?.participants);
    const targetTag = mentions.tag(targetJid);
    const targetMention = mentions.ids([targetJid]);

    await sock.sendMessage(chatId, {
        text: deco('𝙼𝙴𝙽𝚂𝙰𝙹𝙴 𝙵𝙸𝙲𝚃𝙸𝙲𝙸𝙾', `🪷 ${targetTag}\n\n${text}`),
        ...(targetMention.length ? { mentions: targetMention } : {})
    });

    return sock.sendMessage(chatId, {
        text: deco('𝚁𝙴𝚂𝙿𝚄𝙴𝚂𝚃𝙰 𝙳𝙴 𝚈𝙰𝙴', text)
    });
}
