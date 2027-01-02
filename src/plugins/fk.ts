import { proto } from 'baileys';
import { randomBytes } from 'node:crypto';
import { createMentions, decodeJid } from '#simple';
import { getUser } from '#db';
import { deco } from '../lib/perms.ts';

const MENTION_RE = /@(\d{5,16})/g;
const LEADING_MENTION_RE = /^\s*@(\d{5,16})\s*/;
const NUMBER_ONLY_RE = /^[+\d\s().-]+$/;

const cleanLabel = (value: unknown): string | null => {
    const label = String(value ?? '').replace(/^@+/, '').trim();
    return label && !NUMBER_ONLY_RE.test(label) ? label : null;
};

const firstName = (...values: unknown[]): string | null =>
    values.map(cleanLabel).find(Boolean) || null;

const pickName = (entry: any): string | null =>
    firstName(entry?.name, entry?.notify, entry?.pushName, entry?.verifiedName);

export const command = ['fk', 'fakerespuesta'];
export const category = 'fun';
export const description = 'Crea una cita ficticia con menciones separadas para la cita y la respuesta.';
export const needsGroupMetadata = false;

export default async function (sock: any, msg: any, extra: any) {
    const input = String(extra?.rawArgs ?? extra?.args?.join(' ') ?? '').trim();
    const separator = input.indexOf('|');
    const prefix = (global as any).prefix?.[0] || '.';

    if (!input || separator < 0) {
        return msg.reply(deco(
            '𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈',
            `🪷 Responde a alguien y escribe:\n> ${prefix}fk texto falso | respuesta del bot\n\n` +
            `O menciona al autor:\n> ${prefix}fk @usuario texto falso | respuesta del bot\n\n` +
            `🍥 Ejemplo:\n> ${prefix}fk @usuario1 hola @usuario2 | hola qué tal @usuario1`
        ));
    }

    let fakeText = input.slice(0, separator).trim();
    const botText = input.slice(separator + 1).trim().replace(/\s*\(bot\)\s*$/i, '').trim();
    if (!fakeText || !botText) {
        return msg.reply(deco('𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈', '🪷 Escribe el texto ficticio y la respuesta del bot, separados por |.'));
    }

    const decode = (jid: string) => decodeJid(jid);
    const userOf = (jid: string) => String(jid).split('@')[0].split(':')[0];
    const participants = Array.isArray(extra?.participants) ? extra.participants : [];
    const idsOf = (participant: any) =>
        [participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber]
            .filter((jid): jid is string => typeof jid === 'string' && jid.includes('@'))
            .map(decode);

    const allMentionJids = [
        ...(msg.mentionedJidRaw || []),
        ...(msg.mentionedJid || [])
    ].filter(Boolean).map(decode);
    const used = new Set<string>();
    const jidByToken = new Map<string, string>();

    const findInParticipants = (token: string) => {
        for (const participant of participants) {
            const ids = idsOf(participant);
            if (ids.some(id => userOf(id) === token)) {
                return ids.find(id => allMentionJids.includes(id)) || ids.find(id => userOf(id) === token) || null;
            }
        }
        return null;
    };

    const resolveToken = (token: string) => {
        if (jidByToken.has(token)) return jidByToken.get(token)!;
        const jid = allMentionJids.find(candidate => userOf(candidate) === token) ||
            findInParticipants(token) ||
            allMentionJids.find(candidate => !used.has(candidate)) ||
            `${token}@s.whatsapp.net`;
        used.add(jid);
        jidByToken.set(token, jid);
        return jid;
    };

    const relatedIds = (jid: string) => {
        const ids = new Set([jid]);
        for (const participant of participants) {
            const participantIds = idsOf(participant);
            if (participantIds.includes(jid)) participantIds.forEach(id => ids.add(id));
        }
        return [...ids];
    };

    const getLabel = async (jid: string) => {
        const ids = relatedIds(jid);
        const books = [sock.contacts, sock.store?.contacts].filter(Boolean);

        for (const id of ids) {
            for (const book of books) {
                const name = pickName(book[id]);
                if (name) return name;
            }
        }

        for (const participant of participants) {
            if (idsOf(participant).some(id => ids.includes(id))) {
                const name = pickName(participant);
                if (name) return name;
            }
        }

        const senderJid = msg.sender ? decode(msg.sender) : null;
        if (senderJid && ids.includes(senderJid)) {
            const name = firstName(msg.pushName, msg.name);
            if (name) return name;
        }

        const quotedJid = msg.quoted?.sender ? decode(msg.quoted.sender) : null;
        if (quotedJid && ids.includes(quotedJid)) {
            const name = firstName(msg.quoted.pushName, msg.quoted.name);
            if (name) return name;
        }

        for (const id of ids) {
            try {
                const user = getUser(id);
                const name = firstName(user?.name, user?.pushName);
                if (name) return name;
            } catch (error) {
                console.error('[FK USER NAME]:', error);
            }
        }

        for (const id of ids) {
            try {
                const name = cleanLabel(await sock.getName?.(id));
                if (name) return name;
            } catch (error) {
                console.error('[FK CONTACT NAME]:', error);
            }
        }

        return 'usuario';
    };

    const processMentions = async (text: string, names = false) => {
        const tokens = [...new Set([...text.matchAll(MENTION_RE)].map(match => match[1]))];
        const jids = new Map<string, string>();
        const labels = new Map<string, string>();
        for (const token of tokens) {
            const jid = resolveToken(token);
            jids.set(token, jid);
            if (names) labels.set(token, await getLabel(jid));
        }
        const result = text.replace(MENTION_RE, (_match, token: string) =>
            names ? `@${labels.get(token)}` : `@${userOf(jids.get(token)!)}`
        );
        return { text: result, jids: [...new Set(jids.values())], jidByToken: jids };
    };

    let targetJid: string | null = null;
    const leadingMention = fakeText.match(LEADING_MENTION_RE);
    if (leadingMention && allMentionJids.length) {
        targetJid = resolveToken(leadingMention[1]);
        fakeText = fakeText.slice(leadingMention[0].length).trim();
    } else if (msg.quoted?.sender) {
        targetJid = decode(msg.quoted.sender);
    }

    if (!fakeText) {
        return msg.reply(deco('𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈', '🪷 Falta el texto ficticio o la respuesta del bot.'));
    }
    if (!targetJid) {
        return msg.reply(deco(
            '𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈',
            `🪷 Responde al mensaje de la persona que quieres usar en la cita ficticia o menciónala.\n> ${prefix}fk @usuario texto falso | respuesta`
        ));
    }

    const fake = await processMentions(fakeText, true);
    const reply = await processMentions(botText);
    const fakeQuoted = proto.WebMessageInfo.fromObject({
        key: {
            remoteJid: msg.from || msg.chat,
            fromMe: false,
            id: `FK${randomBytes(10).toString('hex').toUpperCase()}`,
            participant: targetJid
        },
        message: { extendedTextMessage: { text: fake.text } },
        participant: targetJid
    });
    const mentions = createMentions(msg.from || msg.chat, sock, msg, participants);
    const replyText = reply.text.replace(MENTION_RE, (_match, token: string) =>
        mentions.tag(reply.jidByToken.get(token) || resolveToken(token))
    );

    return sock.sendMessage(
        msg.from || msg.chat,
        {
            text: deco('𝙵𝙰𝙺𝙴 𝚁𝙴𝙿𝙻𝚈', replyText),
            ...(reply.jids.length ? { mentions: mentions.ids(reply.jids) } : {})
        },
        { quoted: fakeQuoted }
    );
}
