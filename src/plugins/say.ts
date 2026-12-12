import { decodeJid, UserJid } from '#simple';
import { displayUserName } from '../lib/display-name.ts';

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
    const mentions = [...new Set(declared.map(decodeJid).filter(jid => /^\d+@(?:lid|s\.whatsapp\.net)$/.test(jid)))];
    const byNumber = new Map<string, string | null>();
    for (const jid of mentions) {
        const resolved = UserJid(sock, msg.from, jid);
        for (const alias of [jid, resolved]) {
            const number = alias.split('@')[0];
            const previous = byNumber.get(number);
            byNumber.set(number, previous === undefined || previous === resolved ? resolved : null);
        }
    }
    // Conserva las URLs completas y sustituye únicamente las etiquetas que WhatsApp marcó como mención.
    const token = /\b(?:[a-z][\w+.-]*:\/\/|www\.|(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}\/)[^\s<>]+|(?<![\p{L}\p{N}_.@/+=-])@(\d+)(?![\p{L}\p{N}_@/-]|\.[\p{L}\p{N}])/giu;
    const textToSend = text.replace(token, (match: string, number?: string) => {
        if (!number || !byNumber.has(number)) return match;
        const jid = byNumber.get(number);
        return jid ? '@' + displayUserName(jid, msg, sock) : '@Usuario';
    });

    try {
        if (hasImage || hasVideo) {
            const media = await src.download();
            if (hasImage) {
                return sock.sendMessage(msg.from, { image: media, caption: textToSend, mentions });
            }
            return sock.sendMessage(msg.from, { video: media, mimetype: 'video/mp4', caption: textToSend, mentions });
        }

        if (hasAudio) {
            const media = await src.download();
            return sock.sendMessage(msg.from, { audio: media, mimetype: 'audio/mp4', fileName: 'audio.mp3', mentions });
        }

        if (hasSticker) {
            const media = await src.download();
            return sock.sendMessage(msg.from, { sticker: media, mentions });
        }

        if (textToSend) {
            return sock.sendMessage(msg.from, { text: textToSend, mentions });
        }

        return msg.reply('🪷 *SAY*\n\n🍓 Escribe el texto que quieres que repita.');
    } catch (e: any) {
        console.error('[SAY]', e);
        return msg.reply(`🍥 Ocurrió un error al repetir el mensaje.\n🪷 ${e?.message || String(e)}`);
    }
}
