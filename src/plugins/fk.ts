import { proto } from 'baileys';
import { randomBytes } from 'node:crypto';
import { decodeJid, resolveTarget } from '#simple';
import { deco } from '../lib/perms.ts';

const LEADING_MENTION_RE = /^\s*@(\d{5,16})\s*/;

export const command = ['fk', 'fakerespuesta'];
export const category = 'fun';
export const description = 'Crea una cita ficticia.';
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

    const fakeQuoted = proto.WebMessageInfo.fromObject({
        key: {
            remoteJid: chatId,
            fromMe: false,
            id: `FK${randomBytes(10).toString('hex').toUpperCase()}`,
            participant: targetJid
        },
        message: { extendedTextMessage: { text } },
        participant: targetJid
    });

    return sock.sendMessage(chatId, { text }, { quoted: fakeQuoted });
}
