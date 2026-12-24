export const command = ['savestatus', 'guardarestado']
export const category = 'descargas'
export const description = 'Guarda el video de un estado al responderlo.'

export default async function (sock: any, msg: any, _extra: any, _db: any, rawMessage?: any) {
    const quoted = msg.quoted
    if (quoted?.type !== 'videoMessage') {
        return msg.reply('🍓 Responde a un estado con video usando este comando.')
    }

    try {
        const video = await quoted.download()
        if (!video?.length) throw new Error('El estado ya no está disponible')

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
