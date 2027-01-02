import { downloadMediaMessage } from 'baileys';
import pino from 'pino';

export const command = ['ver', 'read', 'view', 'readviewonce'];
export const description = 'Recupera y reenvía medios de una sola vez como imagen, video o audio.';
export const category = 'tools';
export const needsGroupMetadata = false;

export default async function read(sock: any, msg: any) {
    const msgId = msg?.key?.id;
    const chat = msg?.key?.remoteJid || msg?.from;
    const reply = (text: string) => sock.sendMessage(chat, { text }, { quoted: msg });

    try {
        const quoted = msg?.quoted;
        if (!quoted) {
            global.broadcast?.('cmd_progress', { id: msgId, step: 'error', error: 'no_quoted' });
            return reply('   ׄ  ✿  Debes responder a un mensaje de una sola vez.');
        }
        if (!quoted.viewOnce) {
            global.broadcast?.('cmd_progress', { id: msgId, step: 'error', error: 'not_view_once' });
            return reply('   ׄ  ✿  El mensaje citado no es de una sola vez.');
        }

        const type = quoted.type;
        if (!['imageMessage', 'videoMessage', 'audioMessage'].includes(type)) {
            global.broadcast?.('cmd_progress', { id: msgId, step: 'error', error: 'unsupported_type' });
            return reply('   ׄ  ✿  Tipo de multimedia no soportado.');
        }

        const media = quoted.msg;
        if (!media?.mediaKey || !(media.directPath || media.url)) {
            global.broadcast?.('cmd_progress', { id: msgId, step: 'error', error: 'media_not_cached' });
            return reply('   ׄ  ✿  No encontré la clave multimedia guardada. Intenta responder apenas llegue la imagen.');
        }

        global.broadcast?.('cmd_progress', { id: msgId, step: 'downloading' });

        const buffer = await downloadMediaMessage(
            {
                key: quoted.key,
                message: { [type]: media }
            } as any,
            'buffer',
            {},
            {
                logger: sock.logger || pino({ level: 'silent' }),
                reuploadRequest: sock.updateMediaMessage
            }
        );

        if (!buffer?.length) {
            global.broadcast?.('cmd_progress', { id: msgId, step: 'error', error: 'download_failed' });
            return reply('   ׄ  ✿  Parece que hay un error.\n> Repórtalo al grupo oficial.');
        }

        global.broadcast?.('cmd_progress', { id: msgId, step: 'uploading' });
        let result;

        if (type === 'videoMessage') {
            result = await sock.sendMessage(chat, {
                video: buffer,
                caption: media.caption || '',
                mimetype: media.mimetype || 'video/mp4'
            }, { quoted: msg });
        } else if (type === 'imageMessage') {
            result = await sock.sendMessage(chat, {
                image: buffer,
                caption: media.caption || ''
            }, { quoted: msg });
        } else {
            result = await sock.sendMessage(chat, {
                audio: buffer,
                mimetype: media.mimetype || 'audio/ogg; codecs=opus',
                ptt: media.ptt || false
            }, { quoted: msg });
        }

        global.broadcast?.('cmd_progress', { id: msgId, step: 'completed' });
        return result;
    } catch (error: any) {
        console.error('[READ VIEW ONCE]:', error);
        global.broadcast?.('cmd_progress', { id: msgId, step: 'error', error: error.message || String(error) });
        return reply('   ׄ  ✿  Ocurrió un error al intentar descargar el mensaje.');
    }
}
