import axios from 'axios'
import { randomUUID } from 'node:crypto'
import { createWriteStream, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { y2mate, y2mateHeaders, findVideos, videoInfo } from './play.ts'

export const command = ['play2', 'mp4', 'ytmp4', 'ytvideo', 'playvideo']
export const category = 'descargas'
export const description = 'Busca y descarga videos de YouTube en formato MP4.'

const API = 'https://stellarwa.xyz/youtube'
const MAX_SIZE = 40 * 1024 * 1024
const processing = new Set<string>()

const headers = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    Referer: 'https://stellarwa.xyz/youtube',
    Accept: '*/*'
}

function getVideoId(input: string): string | null {
    const match = input.match(
        /(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i
    )

    return match?.[1] || null
}

function cleanTitle(title: string) {
    return title
        .replace(/[\\/:*?"<>|]/g, '')
        .trim()
        .slice(0, 150) || 'YouTube Video'
}

async function downloadFromStellar(url: string, file: string) {
    const response = await axios.get(API, {
        params: {
            format: 'mp4',
            url
        },
        headers,
        responseType: 'stream',
        timeout: 180000,
        signal: AbortSignal.timeout(300000),
        maxRedirects: 5,
        validateStatus: () => true
    })

    const type = String(
        response.headers['content-type'] || ''
    ).toLowerCase()

    console.log(`[PLAY2] Stellar: HTTP ${response.status}`)
    console.log(`[PLAY2] Content-Type: ${type}`)

    if (
        response.status !== 200 ||
        type.includes('json') ||
        type.includes('html') ||
        type.startsWith('audio/')
    ) {
        let body = ''

        for await (const chunk of response.data) {
            body += chunk.toString()

            if (body.length >= 4096) break
        }

        let error = `Stellar HTTP ${response.status}`

        try {
            const json = JSON.parse(body)
            error = json.error || json.message || error
        } catch {
            if (type.includes('html')) {
                error = 'Stellar devolvió HTML en lugar de video'
            } else if (type.startsWith('audio/')) {
                error = 'Stellar devolvió audio en lugar de video'
            }
        }

        throw new Error(error)
    }

    const length = Number(response.headers['content-length'] || 0)
    const expected = Number(response.headers['x-expected-bytes'] || 0)

    if (length > MAX_SIZE || expected > MAX_SIZE) {
        response.data.destroy()
        throw new Error('El video supera los 40 MB')
    }

    let size = 0

    const limiter = new Transform({
        transform(chunk, encoding, callback) {
            size += chunk.length

            if (size > MAX_SIZE) {
                return callback(new Error('El video supera los 40 MB'))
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
        throw new Error('Stellar entregó un archivo vacío o inválido')
    }

    if (
        length &&
        !response.headers['content-encoding'] &&
        size !== length
    ) {
        throw new Error('Descarga incompleta')
    }

    const handle = await fs.open(file, 'r')
    const buffer = Buffer.alloc(32)

    try {
        await handle.read(buffer, 0, buffer.length, 0)
    } finally {
        await handle.close()
    }

    const isMP4 = buffer.toString('ascii', 4, 8) === 'ftyp'

    if (!isMP4) {
        throw new Error('Stellar no entregó un archivo MP4 válido')
    }

    console.log(
        `[PLAY2] Stellar: descarga completada (${(size / 1024 / 1024).toFixed(2)} MB)`
    )
}

async function downloadFromY2mate(videoId: string, file: string, quality: number) {
    const { url } = await y2mate(videoId, 'mp4', quality)
    const signal = AbortSignal.timeout(300000)
    const response = await fetch(url, { headers: y2mateHeaders, signal })
    if (!response.ok || !response.body) throw new Error(`y2mate descarga HTTP ${response.status}`)

    let size = 0
    const limiter = new Transform({
        transform(chunk, encoding, callback) {
            size += chunk.length
            if (size > MAX_SIZE) return callback(new Error('El video supera los 40 MB'))
            callback(null, chunk)
        }
    })

    await pipeline(Readable.fromWeb(response.body as any), limiter, createWriteStream(file), { signal })

    const handle = await fs.open(file, 'r')
    const head = Buffer.alloc(12)
    try {
        await handle.read(head, 0, head.length, 0)
    } finally {
        await handle.close()
    }
    if (size < 1024 || head.toString('ascii', 4, 8) !== 'ftyp') {
        throw new Error('y2mate no entregó un MP4 válido')
    }
}

async function downloadVideo(videoId: string, url: string, file: string) {
    const providers: Array<[string, () => Promise<unknown>]> = [
        ['Stellar', () => downloadFromStellar(url, file)],
        ['y2mate 720p', () => downloadFromY2mate(videoId, file, 720)],
        ['y2mate 360p', () => downloadFromY2mate(videoId, file, 360)]
    ]
    let lastError: unknown

    for (const [name, download] of providers) {
        try {
            await download()
            console.log(`[PLAY2] ${name} OK`)
            return
        } catch (error: any) {
            console.warn(`[PLAY2] ${name}: ${error.message}`)
            lastError = error
        }
    }
    throw lastError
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
            `🍓 𝙴𝚂𝙲𝚁𝙸𝙱𝙴 𝙴𝙻 𝙽𝙾𝙼𝙱𝚁𝙴 𝙾 𝚄𝚁𝙻 𝙳𝙴𝙻 𝚅Í𝙳𝙴𝙾\n\n` +
            `𝙴𝙹𝙴𝙼𝙿𝙻𝙾\n` +
            `> ${global.prefix[0]}play2 Oh Klahoma`
        )
    }

    const key = `${msg.from}:${msg.sender}:${text.toLowerCase()}`

    if (processing.has(key)) {
        return msg.reply(
            '🍥 𝙴𝚂𝚃𝙰 𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰 𝚈𝙰 𝙴𝚂𝚃Á 𝙴𝙽 𝙿𝚁𝙾𝙲𝙴𝚂𝙾 ❀'
        )
    }

    processing.add(key)

    const file = join(tmpdir(), `${randomUUID()}.mp4`)
    const quoted = rawMessage ?? msg

    try {
        const directId = getVideoId(text)

        let video: any

        if (directId) {
            video = await videoInfo(directId).catch((error: any) => {
                console.warn('[PLAY2] Sin información del enlace:', error.message)
                return { url: `https://youtu.be/${directId}` }
            })
        } else {
            video = (await findVideos(text))[0]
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
        const title = video.title || 'YouTube Video'
        const channel = video.autor || video.author?.name || 'Desconocido'
        const duration = video.duration || video.duracion || video.timestamp || 'N/A'
        const views = video.views || video.vistas || 'N/A'
        const thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

        const infoText =
            `ᅟㅤ 𓈒    |꛱ ᷼ |꛱ ᷼ |ㅤֵㅤ  ̄ 𐇽 🍓 ㅤ࣫ㅤ|꛱ ᷼ |꛱ ᷼ |ㅤ 𓈒\n\n` +
            `${global.namebot}\n` +
            `𐴲੭  ˙ 𓂃  🍥  𓂃  ˙\n\n` +
            `🍓͜ᩧ𑂳ᰍ  𝚈𝙾𝚄𝚃𝚄𝙱𝙴 𝚅𝙸𝙳𝙴𝙾\n\n` +
            `🪷 𝚃Í𝚃𝚄𝙻𝙾 ── ${title}\n` +
            `🍥 𝙰𝚄𝚃𝙾𝚁 ── ${channel}\n` +
            `🪷 𝚅𝙸𝚂𝚃𝙰𝚂 ── ${views}\n` +
            `🍥 𝙳𝚄𝚁𝙰𝙲𝙸Ó𝙽 ── ${duration}\n` +
            `📺 𝙵𝙾𝚁𝙼𝙰𝚃𝙾 ── MP4\n\n` +
            `𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰𝙽𝙳𝙾 𝚅Í𝙳𝙴𝙾...\n\n` +
            `ꨄ︎ ${global.nmcreador}`

        void sock.sendMessage(
            msg.from,
            {
                image: { url: thumbnail },
                caption: infoText
            },
            { quoted }
        ).catch(() => msg.reply(infoText)).catch(() => {})

        console.log(`[PLAY2] Descargando: ${url}`)

        await downloadVideo(videoId, url, file)

        await sock.sendMessage(
            msg.from,
            {
                video: { url: file },
                mimetype: 'video/mp4',
                fileName: `${cleanTitle(title)}.mp4`,
                caption: title
            },
            {
                quoted,
                mediaUploadTimeoutMs: 180000
            }
        )

    } catch (error: any) {
        console.error('[PLAY2] Error:', error.message)

        await msg.reply(
            `🍥 No se pudo descargar o enviar el video.\n\n${error.message}`
        )

    } finally {
        processing.delete(key)
        await fs.unlink(file).catch(() => {})
    }
}
