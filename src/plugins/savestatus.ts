import { downloadContentFromMessage } from 'baileys'

// Busca una clave en cualquier nivel: el video puede venir envuelto (estado de grupo, temporal, etc.)
function find(node: any, key: string, depth = 0): any {
    if (!node || typeof node !== 'object' || ArrayBuffer.isView(node) || depth > 8) return null
    if (node[key]) return node[key]
    for (const value of Object.values(node)) {
        const found = find(value, key, depth + 1)
        if (found) return found
    }
    return null
}

export const command = ['savestatus', 'guardarestado']
export const category = 'descargas'
export const description = 'Guarda el video de un estado al responderlo.'

export default async function (sock: any, msg: any, _extra: any, _db: any, rawMessage?: any) {
    const quoted = find(rawMessage?.message, 'quotedMessage')
    const media = find(quoted, 'videoMessage') || find(quoted, 'ptvMessage')

    if (!media) {
        console.warn('[SAVESTATUS] Citado sin video:', Object.keys(quoted || {}), msg.quoted?.type)
        return msg.reply('🍓 Responde a un estado con video usando este comando.')
    }

    try {
        const chunks: Buffer[] = []
        for await (const chunk of await downloadContentFromMessage(media, 'video')) chunks.push(chunk)
        const video = Buffer.concat(chunks)
        if (!video.length) throw new Error('Video vacío')

        await sock.sendMessage(
            msg.from,
            { video, mimetype: 'video/mp4', caption: '🍥 Estado guardado' },
            { quoted: rawMessage ?? msg }
        )
    } catch (error: any) {
        console.error('[SAVESTATUS]', error.message)
        await msg.reply('🍥 No se pudo guardar el estado. Puede que haya expirado.')
    }
}
