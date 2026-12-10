import axios from 'axios'

export default {
  command: ['whatmusic', 'quemusica', 'shazam'],
  category: 'tools',

  run: async (client, m, args) => {
    const url = Array.isArray(args)
      ? args.join(' ').trim()
      : String(args || '').trim()

    if (!/^https?:\/\/\S+$/i.test(url)) {
      return m.reply(
        '🍓͜ᩧ𑂳ᰍ Ingresa el enlace de un audio o video para identificar su música.'
      )
    }

    try {
      await client.sendMessage(m.chat, {
        react: { text: '🕒', key: m.key }
      })

      const { data } = await axios.get(
        'https://api.stellarwa.xyz/tools/whatmusic',
        {
          params: {
            url,
            key: global.key
          },
          timeout: 60000
        }
      )

      const result = data?.result ?? data?.data ?? data
      const music = Array.isArray(result) ? result[0] : result

      const title = music?.title || music?.name
      const artist = music?.artist || music?.author
      const album = music?.album
      const release = music?.release_date

      if (!title) {
        throw new Error('Música no identificada')
      }

      const caption = `𖫨𖫨🪷  𝐘𝐀𝐄 𝐌𝐈𝐊𝐔 𝗕𝗢𝗧˙ᰨᰍ

🍓͜ᩧ𑂳ᰍ  *𝗪𝗵𝗮𝘁 𝗠𝘂𝘀𝗶𝗰*

ꨄ︎  *Título:* ${title}
ꨄ︎  *Artista:* ${artist || 'Desconocido'}
ꨄ︎  *Álbum:* ${album || 'Desconocido'}
ꨄ︎  *Lanzamiento:* ${release || 'Desconocido'}

𐴲੭  ˙ 𓂃  🍥  𓂃  ˙`

      await client.sendMessage(m.chat, {
        text: caption
      }, { quoted: m })

      await client.sendMessage(m.chat, {
        react: { text: '🍓', key: m.key }
      })

    } catch (error) {
      console.error(
        '[WHATMUSIC] Stellar:',
        error.response?.data || error.message
      )

      await client.sendMessage(m.chat, {
        react: { text: '✖️', key: m.key }
      })

      return m.reply(
        '🍓͜ᩧ𑂳ᰍ No fue posible identificar la música del contenido.'
      )
    }
  }
}
