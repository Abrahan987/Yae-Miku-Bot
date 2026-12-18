import axios from 'axios'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, promises as fs } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { playAudioCache, type CachedAudio } from '../lib/play_cache.ts'

const ytdl = createRequire(import.meta.url)('@distube/ytdl-core') as typeof import('@distube/ytdl-core')

export const command = ['play', 'mp3', 'ytmp3', 'ytaudio', 'playaudio']
export const category = 'descargas'
export const description = 'Busca y descarga canciones de YouTube.'

const API = 'https://stellarwa.xyz/youtube'
const Y2META_API = 'https://cnv.cx/v2'
const FRAME_ORIGIN = 'https://frame.y2meta-uk.com'
const MAX_AUDIO_BYTES = 128 * 1024 * 1024
const TRANSFER_TIMEOUT = 3 * 60 * 1000
const processing = new Set<string>()
const pendingDownloads = new Map<string, { promise: Promise<CachedAudio>; waiters: number }>()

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

    return data.result.filter((item: any) =>
        typeof item?.url === 'string' && getVideoId(item.url)
    )
}

async function saveAudioStream(
    stream: NodeJS.ReadableStream,
    file: string,
    source: string,
    mimetype?: string,
    extension?: string,
    expectedLength = 0,
    signal = AbortSignal.timeout(TRANSFER_TIMEOUT)
) {
    if (expectedLength > MAX_AUDIO_BYTES) {
        if ('destroy' in stream && typeof stream.destroy === 'function') stream.destroy()
        throw new Error('El audio supera los 128 MB')
    }
    let size = 0
    const meter = new Transform({
        transform(chunk, encoding, callback) {
            size += chunk.length
            if (size > MAX_AUDIO_BYTES) return callback(new Error('El audio supera los 128 MB'))
            callback(null, chunk)
        }
    })

    await pipeline(stream, meter, createWriteStream(file), { signal })
    if (size < 1024) throw new Error(`${source} entregó un archivo vacío o inválido`)
    if (expectedLength && size !== expectedLength) throw new Error('Descarga incompleta')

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
    const isWebM = buffer[0] === 0x1a && buffer[1] === 0x45 &&
        buffer[2] === 0xdf && buffer[3] === 0xa3
    const isOgg = buffer.toString('ascii', 0, 4) === 'OggS'

    if (!isM4A && !isMP3 && !isWebM && !isOgg) {
        throw new Error(`${source} no entregó un archivo de audio válido`)
    }

    const audioType = isM4A
        ? { mimetype: 'audio/mp4', extension: 'm4a' }
        : isMP3
            ? { mimetype: 'audio/mpeg', extension: 'mp3' }
            : isWebM
                ? { mimetype: 'audio/webm', extension: 'webm' }
                : { mimetype: 'audio/ogg', extension: 'ogg' }

    console.log(`[PLAY] ${source}: descarga completada (${(size / 1024 / 1024).toFixed(2)} MB)`)
    return {
        ...audioType,
        mimetype: mimetype || audioType.mimetype,
        extension: extension || audioType.extension,
        size
    }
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
        response.data.destroy()
        throw new Error(`${source} HTTP ${response.status}: respuesta sin audio`)
    }

    const length = Number(response.headers['content-length'] || 0)
    return saveAudioStream(
        response.data,
        file,
        source,
        undefined,
        undefined,
        length && !response.headers['content-encoding'] ? length : 0
    )
}

async function downloadFromStellar(url: string, file: string) {
    const response = await axios.get(API, {
        params: {
            format: 'mp3',
            url
        },
        headers,
        responseType: 'stream',
        timeout: 30000,
        signal: AbortSignal.timeout(TRANSFER_TIMEOUT),
        maxRedirects: 5,
        maxContentLength: MAX_AUDIO_BYTES,
        validateStatus: () => true
    })

    return saveAudioResponse(response, file, 'Stellar')
}

async function downloadFromYouTube(videoId: string, file: string) {
    const url = `https://www.youtube.com/watch?v=${videoId}`
    const signal = AbortSignal.timeout(TRANSFER_TIMEOUT)
    const info = await ytdl.getInfo(url, {
        lang: 'es',
        requestOptions: {
            signal: AbortSignal.timeout(20000),
            headers: {
                'User-Agent': headers['User-Agent']
            }
        }
    })
    const format = ytdl.chooseFormat(info.formats, {
        quality: 'highestaudio',
        filter: 'audioonly'
    })

    if (!format.hasAudio) throw new Error('YouTube no ofreció una pista de audio')

    const [mime] = format.mimeType.split(';')
    const extension = format.container === 'mp4' ? 'm4a' : format.container
    const stream = ytdl.downloadFromInfo(info, {
        format,
        highWaterMark: 1024 * 1024,
        dlChunkSize: 10 * 1024 * 1024
    })

    return saveAudioStream(
        stream,
        file,
        'Scraper YouTube',
        mime || undefined,
        extension,
        Number(format.contentLength) || 0,
        signal
    )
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
        timeout: 30000,
        signal: AbortSignal.timeout(TRANSFER_TIMEOUT),
        maxRedirects: 10,
        maxContentLength: MAX_AUDIO_BYTES,
        validateStatus: () => true
    })

    return saveAudioResponse(response, file, 'Y2meta')
}

let localDownloads = 0
let retryScraperAt = 0

async function downloadLocal(url: string, file: string) {
    const signal = AbortSignal.timeout(TRANSFER_TIMEOUT)
    const child = spawn(process.env.YAE_YTDLP || 'yt-dlp', [
        '--ignore-config', '--no-playlist', '--no-progress', '--no-warnings',
        '--js-runtimes', 'node', '--socket-timeout', '12', '--retries', '1',
        '--fragment-retries', '1', '--abort-on-unavailable-fragments',
        '--max-filesize', String(MAX_AUDIO_BYTES), '-f', 'bestaudio[ext=m4a]/bestaudio',
        '-o', '-', '--', url
    ], { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], signal })
    const closed = new Promise<void>((resolve, reject) => {
        child.once('error', reject)
        child.once('close', code => code === 0 ? resolve() : reject(new Error('yt-dlp sin audio')))
    })
    // Wait for the stream to close before allowing another provider to reuse this path.
    const copy = saveAudioStream(child.stdout, file, 'yt-dlp', undefined, undefined, 0, signal)
    const [status, result] = await Promise.allSettled([
        closed, copy.catch(error => { child.kill(); throw error })
    ])
    if (status.status === 'rejected') throw status.reason
    if (result.status === 'rejected') throw result.reason
    return result.value
}

async function downloadWithFallback(videoId: string): Promise<CachedAudio> {
    const file = join(tmpdir(), `${randomUUID()}.audio`)
    const url = `https://www.youtube.com/watch?v=${videoId}`
    type Audio = Awaited<ReturnType<typeof downloadFromYouTube>>
    const providers: Array<[string, () => Promise<Audio>]> = []
    if (process.env.YAE_YTDLP !== 'off' && localDownloads < 2) {
        providers.push(['yt-dlp', async () => {
            localDownloads++
            try { return await downloadLocal(url, file) }
            finally { localDownloads-- }
        }])
    }
    if (Date.now() >= retryScraperAt) {
        providers.push(['YouTube', () => downloadFromYouTube(videoId, file)])
    }
    providers.push(['Stellar', () => downloadFromStellar(url, file)],
        ['Y2meta', () => downloadY2metaAudio(videoId, file)])

    try {
        let audio: Audio | undefined
        for (const [name, download] of providers) {
            const start = performance.now()
            try {
                audio = await download()
                console.log(`[PLAY] ${name} OK | ${Math.round(performance.now() - start)} ms`)
                break
            } catch (error: any) {
                const parse = name === 'YouTube' && /parsing watch\.html/i.test(error?.message)
                if (parse) retryScraperAt = Date.now() + 300000
                const reason = parse ? 'watch.html incompatible, pausa 5 min'
                    : error?.code === 'ENOENT' ? 'no instalado' : error?.code || 'sin audio válido'
                console.warn(`[PLAY] ${name}: ${reason} | ${Math.round(performance.now() - start)} ms`)
            }
        }
        if (!audio) throw new Error('Ningún proveedor entregó audio válido')
        return await playAudioCache.store(videoId, file, audio.mimetype, audio.extension)
    } catch (error) {
        await fs.unlink(file).catch(() => {})
        throw error
    }
}

async function acquireAudio(videoId: string): Promise<CachedAudio> {
    const cached = await playAudioCache.acquire(videoId)
    if (cached) return cached

    let pending = pendingDownloads.get(videoId)
    if (!pending) {
        pending = { promise: downloadWithFallback(videoId), waiters: 0 }
        pendingDownloads.set(videoId, pending)
        void pending.promise.then(
            () => {
                if (pendingDownloads.get(videoId) === pending) pendingDownloads.delete(videoId)
            },
            () => {
                if (pendingDownloads.get(videoId) === pending) pendingDownloads.delete(videoId)
            }
        )
    }

    const firstWaiter = pending.waiters++ === 0
    const audio = await pending.promise
    if (!firstWaiter) audio.references++
    return audio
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
    const match = html.match(/(?:\bytInitialData|window\[['"]ytInitialData['"]\])\s*=\s*(\{.+?\})\s*;?\s*<\/script>/s)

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
        const results = await searchYouTube(query)

        if (results.length) return results
    } catch (error: any) {
        console.error('[PLAY] Scraper de YouTube:', error.message)
    }

    console.log('[PLAY] Scraper sin resultados; usando Stellar como respaldo')
    return searchVideo(query)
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

    const key = `${msg.from}:${msg.sender}:${getVideoId(text) || text.toLowerCase()}`

    if (processing.has(key)) {
        return msg.reply('🍥 Esta descarga ya está en proceso.')
    }

    processing.add(key)

    const quoted = rawMessage ?? msg
    let audioAsset: CachedAudio | undefined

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

        const infoPromise = sock.sendMessage(
            msg.from,
            {
                image: { url: thumbnail },
                caption: infoText
            },
            { quoted }
        ).catch(async (error: unknown) => {
            console.error('[PLAY] No se pudo enviar la información:', error)
            await msg.reply(infoText)
        }).catch(() => {
            console.warn('[PLAY] No se pudo enviar la vista previa, se continúa con el audio')
        })

        audioAsset = await acquireAudio(videoId)
        await infoPromise

        const fileName = `${cleanTitle(title)}.${audioAsset.extension}`
        const asDocument = audioAsset.size > 16 * 1024 * 1024 ||
            audioAsset.mimetype === 'audio/webm'
        const media = asDocument
            ? {
                document: { url: audioAsset.file },
                mimetype: audioAsset.mimetype,
                fileName,
                caption: '🍓 Audio'
            }
            : {
                audio: { url: audioAsset.file },
                mimetype: audioAsset.mimetype,
                fileName,
                ptt: false
            }

        await sock.sendMessage(msg.from, media, {
            quoted,
            mediaUploadTimeoutMs: TRANSFER_TIMEOUT
        })

    } catch (error: any) {
        console.error('[PLAY] Error:', error.message)

        await msg.reply(
            '🍥 No se pudo descargar o enviar el audio. Intenta de nuevo en unos momentos.'
        )

    } finally {
        processing.delete(key)
        if (audioAsset) {
            await playAudioCache.release(audioAsset).catch(() => {
                console.warn('[PLAY] No se pudo eliminar el archivo temporal')
            })
        }
    }
}
