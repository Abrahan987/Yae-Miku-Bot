import { decodeJid } from '#simple';
import { deco } from '../lib/perms.ts';

export const command = ['readviewonce', 'read', 'readvo'];
export const category = 'utils';
export const description = 'Vuelve a compartir una foto, video o audio propio en este chat.';

function sameAuthor(sock: any, msg: any): boolean {
    const quoted = msg.quoted;
    const sender = msg.key?.fromMe
        ? [sock.user?.id, sock.user?.lid]
        : [msg.sender, msg.key?.participant, msg.key?.participantAlt, msg.key?.participantPn];
    const ids = new Set(sender.map(decodeJid).filter(id => id && !id.endsWith('@g.us')));
    return [quoted.sender, quoted.senderRaw, quoted.key?.participantRaw]
        .some(id => ids.has(decodeJid(id)));
}

export default async function (sock: any, msg: any) {
    const reply = (text: string) => msg.reply(deco('𝚁𝙴𝙰𝙳', '🪷 ' + text));
    const quoted = msg.quoted;
    if (!quoted) return reply('Responde a una foto, video o audio de una sola vista que tú hayas enviado.');

    const { type, msg: media } = quoted;
    if (!['imageMessage', 'videoMessage', 'audioMessage'].includes(type)) {
        return reply('Solo puedo leer fotos, videos y audios.');
    }
    if (!sameAuthor(sock, msg)) {
        return reply('Solo quien envió el archivo puede volver a compartirlo con este comando.');
    }
    if (!media || typeof quoted.download !== 'function') {
        return reply('La cita no contiene un archivo disponible.');
    }

    try {
        const buffer = await quoted.download();
        if (!buffer?.length) return reply('No pude descargar el archivo. Puedes volver a enviarlo desde tu dispositivo.');

        const caption = media.caption || '';
        const content = type === 'audioMessage'
            ? { audio: buffer, mimetype: media.mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(media.ptt) }
            : type === 'videoMessage'
                ? { video: buffer, caption, mimetype: media.mimetype || 'video/mp4' }
                : { image: buffer, caption };
        return await sock.sendMessage(msg.from, content, { quoted: msg });
    } catch (error: any) {
        console.error('[READ]', error?.output?.statusCode || error?.code || error?.name || 'Error');
        return reply('No pude leer o enviar el archivo. Inténtalo de nuevo.');
    }
}
