import { downloadContentFromMessage, extractMessageContent } from 'baileys';

export const command = ['readviewonce', 'read', 'readvo'];
export const category = 'utils';

export default async function (sock, msg) {
    const quoted = msg.quoted;
    if (!quoted) {
        return msg.reply('🪷 READ\n\n🍓 Responde a un mensaje de "ver una vez" para ver su contenido.');
    }

    try {
        let content = extractMessageContent(quoted.message || quoted);

        // ESTO ES LO QUE FALTABA: desempaquetar viewOnce
        // Repetimos hasta sacar el envoltorio
        while (content?.viewOnceMessage || content?.viewOnceMessageV2 || content?.viewOnceMessageV2Extension || content?.ephemeralMessage) {
            content = content.viewOnceMessage?.message 
                   || content.viewOnceMessageV2?.message
                   || content.viewOnceMessageV2Extension?.message
                   || content.ephemeralMessage?.message;
            content = extractMessageContent(content);
        }

        if (!content) return msg.reply('🍥 No se pudo extraer el contenido.');

        const messageType = Object.keys(content)[0]; // ahora sí va a ser imageMessage / videoMessage
        const mediaMessage = content[messageType];

        if (!mediaMessage?.directPath && !mediaMessage?.url) {
            return msg.reply('🍥 WhatsApp ya borró este contenido. Tenés que usar el comando apenas llega el mensaje, sin abrirlo antes.');
        }

        const stream = await downloadContentFromMessage(
            mediaMessage,
            messageType.replace('Message', '').toLowerCase()
        );

        let buffer = Buffer.from([]);
        for await (const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk]);
        }

        if (/video/i.test(messageType)) {
            return sock.sendMessage(msg.from, { video: buffer, caption: mediaMessage.caption || '', mimetype: 'video/mp4' }, { quoted: msg });
        }
        if (/image/i.test(messageType)) {
            return sock.sendMessage(msg.from, { image: buffer, caption: mediaMessage.caption || '' }, { quoted: msg });
        }
        if (/audio/i.test(messageType)) {
            return sock.sendMessage(msg.from, { audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: mediaMessage.ptt || false }, { quoted: msg });
        }

        return msg.reply('🍥 El tipo de contenido no es compatible.');
    } catch (e) {
        console.error('[READ]', e);
        return msg.reply(🍥 Ocurrió un error al leer el contenido.\n🪷 ${e?.message || String(e)});
    }
}
