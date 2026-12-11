import axios from 'axios'
import FormData from 'form-data'
import { downloadMediaMessage } from 'baileys'

export const command = ['whatmusic', 'quemusica', 'shazam']
export const category = 'tools'
export const description = 'Identifica la música de un audio o video'
export const needsGroupMetadata = false

export default async function (
  sock: any,
  msg: any,
  extra: any
) {
  const chat = msg.key.remoteJid
  const endpoint = 'https://api.stellarwa.xyz/tools/whatmusic'

  const args = extra?.args || []
  const url = Array.isArray(args)
    ? args.join(' ').trim()
    : String(args).trim()

  const reply = (text: string) =>
    sock.sendMessage(chat, { text }, { quoted: msg })

  const react = (text: string) =>
    sock.sendMessage(chat, {
      react: { text, key: msg.key }
    }).catch(() => {})

  try {
    const message = msg.message || {}

    const content =
      message.extendedTextMessage ||
      message.videoMessage ||
      message.audioMessage ||
      message.imageMessage ||
      {}

    const context = content.contextInfo
    const quoted = context?.quotedMessage

    let media =
      quoted ||
      (message.videoMessage || message.audioMessage
        ? message
        : null)

    if (media?.viewOnceMessageV2) {
      media = media.viewOnceMessageV2.message
    }

    if (media?.ephemeralMessage) {
      media = media.ephemeralMessage.message
    }

    const isVideo = !!media?.videoMessage
    const isAudio = !!media?.audioMessage
    const isUrl = /^https?:\/\/\S+$/i.test(url)

    if (!isVideo && !isAudio && !isUrl) {
      return reply(
        '✿ Responde a un video, audio o nota de voz para identificar su música.'
      )
    }

    await react('🕒')

    let data: any

    if (isUrl) {
      const response = await axios.get(endpoint, {
        params: {
          url,
          key: global.key
        },
        timeout: 90000
      })

      data = response.data

    } else {
      const mediaMessage = {
        key: quoted
          ? {
              remoteJid: chat,
              id: context.stanzaId,
              participant: context.participant
            }
          : msg.key,
        message: media
      }

      const buffer = await downloadMediaMessage(
        mediaMessage as any,
        'buffer',
        {},
        {
          logger: sock.logger,
          reuploadRequest: sock.updateMediaMessage
        }
      )

      if (!buffer || !buffer.length) {
        throw new Error('No se pudo descargar el archivo')
      }

      const mimetype = isVideo
        ? media.videoMessage.mimetype || 'video/mp4'
        : media.audioMessage.mimetype || 'audio/ogg'

      const extension = isVideo
        ? 'mp4'
        : mimetype.includes('mpeg')
          ? 'mp3'
          : mimetype.includes('mp4')
            ? 'm4a'
            : 'ogg'

      const form = new FormData()

      form.append('file', buffer, {
        filename: `whatmusic.${extension}`,
        contentType: mimetype
      })

      const response = await axios.post(endpoint, form, {
        params: {
          key: global.key
        },
        headers: form.getHeaders(),
        timeout: 90000,
        maxBodyLength: Infinity,
        maxContentLength: Infinity
      })

      data = response.data
    }

    console.log('[WHATMUSIC] Stellar:', data)

    const result = data?.result ?? data?.data ?? data
    const music = Array.isArray(result) ? result[0] : result

    const title = music?.title || music?.name
    const artist = music?.artist || music?.author
    const album = music?.album
    const release =
      music?.release_date || music?.releaseDate

    if (!title) {
      throw new Error('No se encontró ninguna canción')
    }

    const text = `╭ׄ─ׅ─ׄ─ׅ─ׄ─ׅ─ׄ─ׅ─ׄ─ׅ─ׄ─ׅ╮
   𖹭  *𝚆𝙷𝙰𝚃 𝙼𝚄𝚂𝙸𝙲*
╰ׄ─ׅ─ׄ─ׅ─ׄ─ׅ─ׄ─ׅ─ׄ─ׅ─ׄ─ׅ╯

> ✿ *Título:* ${title}
> ✿ *Artista:* ${artist || 'Desconocido'}
> ✿ *Álbum:* ${album || 'Desconocido'}
> ✿ *Lanzamiento:* ${release || 'Desconocido'}

${global.namebot || 'Yae Miku Bot'}`

    await reply(text)
    await react('✔️')

  } catch (error: any) {
    console.error(
      '[WHATMUSIC] Stellar:',
      error.response?.status || error.message,
      error.response?.data || ''
    )

    await react('✖️')

    await reply(
      '✿ No se pudo identificar la música del contenido.'
    )
  }
}
