import { decodeJid, UserJid } from '#simple';
import { createMentions } from '../lib/mentions.ts';

export const command = ['say', 'decir'];
export const category = 'utils';
export const description = 'Repetir un mensaje como el bot.';

export default async function (sock: any, msg: any, extra: any) {
    const userText = extra.rawArgs ?? extra.args.join(' ');
    const src = msg.quoted || msg;
    const mediaType = src.type || src.mtype;
    const hasImage = Boolean(src.message?.imageMessage || mediaType === 'imageMessage');
    const hasVideo = Boolean(src.message?.videoMessage || mediaType === 'videoMessage');
    const hasAudio = Boolean(src.message?.audioMessage || mediaType === 'audioMessage');
    const hasSticker = Boolean(src.message?.stickerMessage || mediaType === 'stickerMessage');
    const originalText = src.caption || src.text || src.body || '';
    const text = userText || originalText;
    const declared: string[] = !userText && msg.quoted
        ? src.msg?.contextInfo?.mentionedJid || []
        : msg.mentionedJidRaw || msg.mentionedJid || [];
    const tags = createMentions(msg.from, sock, msg, extra?.participants);
    const mentions = [...new Set(declared.map(decodeJid).filter(Boolean))];
    const byNumber = new Map<string, string | null>();
    for (const jid of mentions) {
        const native = tags.ids([jid])[0];
        if (!native) continue;
        const resolved = UserJid(sock, msg.from, jid);
        for (const alias of [jid, resolved, native]) {
            const number = alias.split('@')[0];
            const previous = byNumber.get(number);
            byNumber.set(number, previous === undefined || previous === native ? native : null);
        }
    }
    // Conserva las URLs completas y sustituye únicamente las etiquetas que WhatsApp marcó como mención.
    const token = /\b(?:[a-z][\w+.-]*:\/\/|www\.|(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}\/)[^\s<>]+|(?<![\p{L}\p{N}_.@/+=-])@(\d+)(?![\p{L}\p{N}_@/-]|\.[\p{L}\p{N}])/giu;
    const used = new Set<string>();
    const textToSend = text.replace(token, (match: string, number?: string) => {
        if (!number || !byNumber.has(number)) return match;
        const jid = byNumber.get(number);
        if (!jid) return match;
        used.add(jid);
        return tags.tag(jid);
    });

    const inlineMentions = [...used];

    try {
        if (hasImage || hasVideo) {
            const media = await src.download();
            if (hasImage) {
                return sock.sendMessage(msg.from, { image: media, caption: textToSend, mentions: inlineMentions });
            }
            return sock.sendMessage(msg.from, { video: media, mimetype: 'video/mp4', caption: textToSend, mentions: inlineMentions });
        }

        if (hasAudio) {
            const media = await src.download();
            return sock.sendMessage(msg.from, { audio: media, mimetype: 'audio/mp4', fileName: 'audio.mp3', mentions: inlineMentions });
        }

        if (hasSticker) {
            const media = await src.download();
            return sock.sendMessage(msg.from, { sticker: media, mentions: inlineMentions });
        }

        if (textToSend) {
            return sock.sendMessage(msg.from, { text: textToSend, mentions: inlineMentions });
        }

        return msg.reply('🪷 *SAY*\n\n🍓 Escribe el texto que quieres que repita.');
    } catch (e: any) {
        console.error('[SAY]', e);
        return msg.reply(`🍥 Ocurrió un error al repetir el mensaje.\n🪷 ${e?.message || String(e)}`);
    }
}
