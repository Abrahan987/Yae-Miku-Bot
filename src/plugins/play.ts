import axios from 'axios'
import { randomUUID } from 'node:crypto'
import { createWriteStream, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export const command = ['play', 'mp3', 'ytmp3', 'ytaudio', 'playaudio']
export const category = 'descargas'
export const description = 'Busca y descarga canciones de YouTube.'

const API = 'https://stellarwa.xyz/youtube'
const Y2META_API = 'https://cnv.cx/v2'
const FRAME_ORIGIN = 'https://frame.y2meta-uk.com'
const MAX_SIZE = 40 * 1024 * 1024
const processing = new Set<string>()

const headers = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    Referer: 'https://stellarwa.xyz/youtube',
    Accept: '*/*'
}

const y2metaHeaders = {
    'User-Agent': headers['User-Agent'],
    Origin: FRAME_ORIGIN,
    Referer: `${FRAME_ORIGIN}/`,
    Accept: '*/*'
}

function getVideoId(input: string): string | null {
    const match = input.match(
        /(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i
    )

    return match?.[1] || null
}

function cleanTitle(title: string) {
    return title
        .replace(/[\\/:*?"<>|]/g, '')
        .trim()
        .slice(0, 150) || 'YouTube Audio'
}

async function searchVideo(query: string) {
    const { data, status } = await axios.get(`${API}/search`, {
        params: { query },
        headers,
        timeout: 20000,
        validateStatus: () => true
    })

    console.log(`[PLAY] Stellar Search: HTTP ${status}`)

    if (status !== 200) {
        throw new Error(`Stellar Search HTTP ${status}`)
    }

    if (!data?.status || !Array.isArray(data.result)) {
        throw new Error(data?.error || 'Respuesta de búsqueda inválida')
    }

    return data.result
}

async function saveAudioResponse(response: any, file: string, source: string) {
    const type = String(
        response.headers['content-type'] || ''
    ).toLowerCase()

    console.log(`[PLAY] ${source}: HTTP ${response.status}`)
    console.log(`[PLAY] ${source} Content-Type: ${type}`)

    if (
        response.status !== 200 ||
        type.includes('json') ||
        type.includes('html')
    ) {
        let body = ''

        for await (const chunk of response.data) {
            body += chunk.toString()

            if (body.length >= 4096) break
        }
        response.data.destroy()

        let error = `${source} HTTP ${response.status}`

        try {
            const json = JSON.parse(body)
            error = json.error || json.message || error
        } catch {
            if (type.includes('html')) {
                error = 'Stellar devolvió HTML en lugar de audio'
            }
        }

        throw new Error(error)
    }

    const length = Number(response.headers['content-length'] || 0)

    if (length > MAX_SIZE) {
        response.data.destroy()
        throw new Error('El audio supera los 40 MB')
    }

    let size = 0

    const limiter = new Transform({
        transform(chunk, encoding, callback) {
            size += chunk.length

            if (size > MAX_SIZE) {
                return callback(new Error('El audio supera los 40 MB'))
            }

            callback(null, chunk)
        }
    })

    await pipeline(
        response.data,
        limiter,
        createWriteStream(file)
    )

    if (size < 1024) {
        throw new Error(`${source} entregó un archivo vacío o inválido`)
    }

    if (length && !response.headers['content-encoding'] && size !== length) {
        throw new Error('Descarga incompleta')
    }

    const handle = await fs.open(file, 'r')
    const buffer = Buffer.alloc(32)

    try {
        await handle.read(buffer, 0, buffer.length, 0)
    } finally {
        await handle.close()
    }

    const isM4A = buffer.toString('ascii', 4, 8) === 'ftyp'

    const isMP3 =
        buffer.toString('ascii', 0, 3) === 'ID3' ||
        (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)

    if (!isM4A && !isMP3) {
        throw new Error(`${source} no entregó un audio válido`)
    }

    console.log(
        `[PLAY] ${source}: descarga completada (${(size / 1024 / 1024).toFixed(2)} MB)`
    )

    return {
        mimetype: isM4A ? 'audio/mp4' : 'audio/mpeg',
        extension: isM4A ? 'm4a' : 'mp3'
    }
}

async function downloadAudio(url: string, file: string) {
    const response = await axios.get(API, {
        params: {
            format: 'mp3',
            url
        },
        headers,
        responseType: 'stream',
        timeout: 120000,
        signal: AbortSignal.timeout(180000),
        maxRedirects: 5,
        validateStatus: () => true
    })

    return saveAudioResponse(response, file, 'Stellar')
}

async function getY2metaAudioUrl(videoId: string) {
    const keyResponse = await fetch(
        `${Y2META_API}/sanity/key?id=${encodeURIComponent(videoId)}`,
        {
            headers: {
                ...y2metaHeaders,
                'Content-Type': 'application/json'
            },
            signal: AbortSignal.timeout(20000)
        }
    )

    if (!keyResponse.ok) {
        throw new Error(`Y2meta sanity/key respondió ${keyResponse.status}`)
    }

    const keyData = await keyResponse.json() as { key?: string }

    if (!keyData.key) {
        throw new Error('Y2meta no devolvió una key')
    }

    const body = new URLSearchParams({
        link: `https://youtu.be/${videoId}`,
        format: 'mp3',
        audioBitrate: '128',
        videoQuality: '720',
        filenameStyle: 'pretty',
        vCodec: 'h264'
    })

    const converterResponse = await fetch(`${Y2META_API}/converter`, {
        method: 'POST',
        headers: {
            ...y2metaHeaders,
            'Content-Type': 'application/x-www-form-urlencoded',
            key: keyData.key
        },
        body,
        signal: AbortSignal.timeout(30000)
    })

    if (!converterResponse.ok) {
        throw new Error(`Y2meta converter respondió ${converterResponse.status}`)
    }

    const converterData = await converterResponse.json() as { url?: string }

    if (!converterData.url) {
        throw new Error('Y2meta no devolvió un enlace de audio')
    }

    const audioUrl = new URL(converterData.url)

    if (audioUrl.protocol !== 'https:') {
        throw new Error('Y2meta devolvió un enlace de audio no seguro')
    }

    return audioUrl.toString()
}

async function downloadY2metaAudio(videoId: string, file: string) {
    const url = await getY2metaAudioUrl(videoId)
    const response = await axios.get(url, {
        headers: y2metaHeaders,
        responseType: 'stream',
        timeout: 0,
        signal: AbortSignal.timeout(180000),
        maxRedirects: 10,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        validateStatus: () => true
    })

    return saveAudioResponse(response, file, 'Y2meta')
}

async function searchYouTube(query: string) {
    const response = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es`,
        {
            headers: {
                'User-Agent': headers['User-Agent'],
                'Accept-Language': 'es-ES,es;q=0.9',
                Cookie: 'CONSENT=YES+1; SOCS=CAI'
            },
            signal: AbortSignal.timeout(20000)
        }
    )

    if (!response.ok) {
        throw new Error(`YouTube respondió ${response.status}`)
    }

    const html = await response.text()
    const match = html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s)

    if (!match) {
        throw new Error('No se pudo leer la página de resultados de YouTube')
    }

    const data = JSON.parse(match[1])
    const sections =
        data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || []
    const results = []

    for (const section of sections) {
        for (const item of section?.itemSectionRenderer?.contents || []) {
            const video = item.videoRenderer

            if (!video?.videoId || !video.lengthText) continue

            results.push({
                title: video.title?.runs?.[0]?.text || 'YouTube Audio',
                url: `https://youtu.be/${video.videoId}`,
                author: {
                    name: video.ownerText?.runs?.[0]?.text || 'Desconocido'
                },
                duration: video.lengthText?.simpleText || 'N/A',
                views: video.viewCountText?.simpleText || 'N/A'
            })

            if (results.length >= 5) return results
        }
    }

    return results
}

async function findVideos(query: string) {
    try {
        const results = await searchVideo(query)

        if (results.length) return results
    } catch (error: any) {
        console.error('[PLAY] Stellar Search:', error.message)
    }

    console.log('[PLAY] Usando scraper de YouTube como respaldo')
    return searchYouTube(query)
}

export default async function (
    sock: any,
    msg: any,
    extra: any,
    db: any,
    rawMessage?: any
) {
    const text = (extra.args || []).join(' ').trim()

    if (!text) {
        return msg.reply(
            `🍓 𝙴𝚂𝙲𝚁𝙸𝙱𝙴 𝙴𝙻 𝙽𝙾𝙼𝙱𝚁𝙴 𝙾 𝚄𝚁𝙻 𝙳𝙴 𝙻𝙰 𝙲𝙰𝙽𝙲𝙸Ó𝙽\n\n` +
            `𝙴𝙹𝙴𝙼𝙿𝙻𝙾\n` +
            `> ${global.prefix[0]}play Oh Klahoma`
        )
    }

    const key = `${msg.from}:${msg.sender}:${text.toLowerCase()}`

    if (processing.has(key)) {
        return msg.reply('🍥 Esta descarga ya está en proceso.')
    }

    processing.add(key)

    const file = join(tmpdir(), `${randomUUID()}.audio`)
    const quoted = rawMessage ?? msg

    try {
        const directId = getVideoId(text)

        let video: any

        if (directId) {
            const results = await findVideos(directId).catch((error: any) => {
                console.error('[PLAY] No se pudo obtener información del enlace:', error.message)
                return []
            })

            video = results.find(
                (item: any) => getVideoId(item.url || '') === directId
            ) || {
                title: 'YouTube Audio',
                url: `https://youtu.be/${directId}`
            }
        } else {
            const results = await findVideos(text)

            video = results[0]
        }

        if (!video) {
            return msg.reply(
                '🍥 𝙽𝙾 𝙴𝙽𝙲𝙾𝙽𝚃𝚁É 𝚅Í𝙳𝙴𝙾𝚂 𝙿𝙰𝚁𝙰 𝙴𝚂𝙰 𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰 ❀'
            )
        }

        const videoId = directId || getVideoId(video.url || '')

        if (!videoId) {
            throw new Error('No se pudo obtener el ID del video')
        }

        const url = `https://www.youtube.com/watch?v=${videoId}`
        const title = video.title || 'YouTube Audio'
        const channel = video.autor || video.author?.name || 'Desconocido'
        const duration = video.duration || video.duracion || video.timestamp || 'N/A'
        const views = video.views || video.vistas || 'N/A'
        const thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

        const infoText =
            `ᅟㅤ 𓈒    |꛱ ᷼ |꛱ ᷼ |ㅤֵㅤ  ̄ 𐇽 🍓 ㅤ࣫ㅤ|꛱ ᷼ |꛱ ᷼ |ㅤ 𓈒\n\n` +
            `${global.namebot}\n` +
            `𐴲੭  ˙ 𓂃  🍥  𓂃  ˙\n\n` +
            `🍓͜ᩧ𑂳ᰍ  𝚈𝙾𝚄𝚃𝚄𝙱𝙴\n\n` +
            `🪷 𝚃Í𝚃𝚄𝙻𝙾 ── ${title}\n` +
            `🍥 𝙲𝙰𝙽𝙰𝙻 ── ${channel}\n` +
            `🪷 𝚅𝙸𝚂𝚃𝙰𝚂 ── ${views}\n` +
            `🍥 𝙳𝚄𝚁𝙰𝙲𝙸Ó𝙽 ── ${duration}\n` +
            `🪷 𝙵𝙾𝚁𝙼𝙰𝚃𝙾 ── AUDIO\n\n` +
            `𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰𝙽𝙳𝙾 𝙰𝚄𝙳𝙸𝙾...\n\n` +
            `ꨄ︎ ${global.nmcreador}`

        void sock.sendMessage(
            msg.from,
            {
                image: { url: thumbnail },
                caption: infoText
            },
            { quoted }
        ).catch(() => msg.reply(infoText)).catch(() => {})

        let audio: { mimetype: string; extension: string }

        try {
            console.log(`[PLAY] Descargando desde Stellar: ${url}`)
            audio = await downloadAudio(url, file)
        } catch (stellarError: any) {
            console.error('[PLAY] Stellar falló; intentando Y2meta:', stellarError.message)

            try {
                audio = await downloadY2metaAudio(videoId, file)
            } catch (y2metaError: any) {
                throw new Error(
                    `Stellar: ${stellarError.message}; Y2meta: ${y2metaError.message}`
                )
            }
        }

        await sock.sendMessage(
            msg.from,
            {
                audio: { url: file },
                mimetype: audio.mimetype,
                fileName: `${cleanTitle(title)}.${audio.extension}`,
                ptt: false
            },
            {
                quoted,
                mediaUploadTimeoutMs: 120000
            }
        )

    } catch (error: any) {
        console.error('[PLAY] Error:', error.message)

        await msg.reply(
            `🍥 No se pudo descargar o enviar el audio.\n\n${error.message}`
        )

    } finally {
        processing.delete(key)
        await fs.unlink(file).catch(() => {})
    }
}
