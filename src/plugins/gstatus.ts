export const command = ['estadogrupo', 'gstatus']
export const category = 'admin'
export const description = 'Publica una foto, video o texto como estado del grupo.'
export const admin = true
export const botAdmin = false

export default async function (sock: any, msg: any, extra: any) {
    if (!msg.isGroup) return msg.reply('🍓 Este comando solo funciona en grupos.')

    const quoted = msg.quoted
    const type = quoted?.type
    const isMedia = type === 'imageMessage' || type === 'videoMessage'
    const text = (extra?.args || []).join(' ').trim() || (isMedia ? quoted?.msg?.caption : quoted?.body) || ''

    if (!isMedia && !text) {
        return msg.reply('🍓 Responde a una foto o video, o escribe: .estadogrupo tu texto')
    }

    try {
        let content: any = { text }

        if (isMedia) {
            const buffer = await quoted.download()
            if (!buffer?.length) return msg.reply('🍥 No pude descargar ese archivo.')
            content = type === 'videoMessage'
                ? { video: buffer, caption: text }
                : { image: buffer, caption: text }
        }

        await sock.sendMessage(msg.from, { ...content, groupStatus: true })
        return msg.reply('🍥 Publicado en el estado del grupo.')
    } catch (error: any) {
        console.error('[ESTADOGRUPO]', error.message)
        return msg.reply('🍥 No se pudo publicar el estado del grupo.')
    }
}
