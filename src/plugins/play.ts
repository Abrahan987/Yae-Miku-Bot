```ts
import axios from 'axios'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import yts from 'yt-search'
import { playAudioCache, type CachedAudio } from '../lib/play_cache.ts'

export const command = ['play', 'mp3', 'ytmp3', 'ytaudio', 'playaudio']
export const category = 'descargas'
export const description = 'Busca y descarga canciones de YouTube.'

const API = 'https://stellarwa.xyz/youtube'
const STEPHANY_API = 'https://api.stephany.shop'
const SYLPHY_API = 'https://sylphyy.xyz'
const LINK_TIMEOUT = 20000
const TRANSFER_TIMEOUT = 3 * 60 * 1000
const LOCAL_DELAY = 6000
const SEARCH_TTL = 10 * 60 * 1000

const processing = new Set<string>()
const pendingDownloads = new Map<string, { promise: Promise<CachedAudio>; waiters: number }>()
const searches = new Map<string, { video: any; expires: number }>()

const headers = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    Referer: 'https://stellarwa.xyz/youtube',
    Accept: '*/*'
}

const Y2MATE_API = 'https://cnv.cx/v2'
const FRAME_ORIGIN = 'https://frame.y2meta-uk.com'

export const y2mateHeaders = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    Origin: FRAME_ORIGIN,
    Referer: `${FRAME_ORIGIN}/`,
    Accept: '*/*'
}

export async function y2mate(
    videoId: string,
    format: 'mp3' | 'mp4',
    quality = format === 'mp3' ? 128 : 720
) {
    const keyResponse = await fetch(
        `${Y2MATE_API}/sanity/key?id=${encodeURIComponent(videoId)}`,
        {
            headers: {
                ...y2mateHeaders,
                'Content-Type': 'application/json'
            },
            signal: AbortSignal.timeout(20000)
        }
    )

    if (!keyResponse.ok) {
        throw new Error(`y2mate key HTTP ${keyResponse.status}`)
    }

    const { key } = await keyResponse.json() as { key?: string }

    if (!key) {
        throw new Error('y2mate no devolvió una key')
    }

    const response = await fetch(`${Y2MATE_API}/converter`, {
        method: 'POST',
        headers: {
            ...y2mateHeaders,
            'Content-Type': 'application/x-www-form-urlencoded',
            key
        },
        body: new URLSearchParams({
            link: `https://youtu.be/${videoId}`,
            format,
            audioBitrate: String(format === 'mp3' ? quality : 128),
            videoQuality: String(format === 'mp4' ? quality : 720),
            filenameStyle: 'pretty',
            vCodec: 'h264'
        }),
        signal: AbortSignal.timeout(60000)
    })

    if (!response.ok) {
        throw new Error(`y2mate converter HTTP ${response.status}`)
    }

    const data = await response.json() as {
        url?: string
        filename?: string
    }

    if (!data.url?.startsWith('https://')) {
        throw new Error('y2mate no devolvió un enlace')
    }

    return {
        url: data.url,
        filename: data.filename
    }
}

const toVideo = (video: any) => ({
    title: video.title,
    url: video.url,
    author: {
        name: video.author?.name || 'Desconocido'
    },
    duration: video.timestamp || 'N/A',
    views: video.views ?? 'N/A'
})

export async function findVideos(query: string) {
    const { videos } = await yts(query)
    return videos.slice(0, 5).map(toVideo)
}

export async function videoInfo(videoId: string) {
    return toVideo(await yts({ videoId }))
}

async function firstVideo(query: string) {
    const key = query.toLowerCase()

    const saved = searches.get(key)

    if (saved && saved.expires > Date.now()) {
        return saved.video
    }

    const video = (await findVideos(query))[0]

    if (video) {
        searches.delete(key)

        searches.set(key, {
            video,
            expires: Date.now() + SEARCH_TTL
        })

        if (searches.size > 200) {
            searches.delete(searches.keys().next().value!)
        }
    }

    return video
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

function escapeHtml(value: any) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
}

function formatTime(seconds: any) {
    const value = Math.floor(Number(seconds) || 0)
    const minutes = Math.floor(value / 60)
    const secs = value % 60

    return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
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
    let size = 0

    const meter = new Transform({
        highWaterMark: 1 << 20,

        transform(chunk, encoding, callback) {
            size += chunk.length
            callback(null, chunk)
        }
    })

    await pipeline(
        stream,
        meter,
        createWriteStream(file, { highWaterMark: 1 << 20 }),
        { signal }
    )

    if (size < 1024) {
        throw new Error(`${source} entregó un archivo vacío o inválido`)
    }

    if (expectedLength && size !== expectedLength) {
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

    const isWebM =
        buffer[0] === 0x1a &&
        buffer[1] === 0x45 &&
        buffer[2] === 0xdf &&
        buffer[3] === 0xa3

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

    return {
        ...audioType,
        mimetype: mimetype || audioType.mimetype,
        extension: extension || audioType.extension,
        size
    }
}

async function saveAudioResponse(
    response: any,
    file: string,
    source: string,
    signal?: AbortSignal
) {
    const type = String(
        response.headers['content-type'] || ''
    ).toLowerCase()

    if (
        response.status !== 200 ||
        type.includes('json') ||
        type.includes('html')
    ) {
        response.data.destroy()

        throw new Error(
            `${source} HTTP ${response.status}: respuesta sin audio`
        )
    }

    const length = Number(
        response.headers['content-length'] || 0
    )

    return saveAudioStream(
        response.data,
        file,
        source,
        undefined,
        undefined,
        length && !response.headers['content-encoding']
            ? length
            : 0,
        signal
    )
}

type Link = {
    name: string
    url: string
    headers: Record<string, string>
}

async function apiLink(
    name: string,
    endpoint: string,
    cancel: AbortSignal
): Promise<Link> {
    const response = await fetch(endpoint, {
        headers: {
            accept: 'application/json'
        },
        signal: AbortSignal.any([
            cancel,
            AbortSignal.timeout(LINK_TIMEOUT)
        ])
    })

    if (!response.ok) {
        throw new Error(`${name} HTTP ${response.status}`)
    }

    const data: any = await response.json()

    const url = [
        data?.result?.dl_url,
        data?.result?.download,
        data?.result?.downloadUrl,
        data?.dl_url,
        data?.download,
        data?.dl,
        data?.data?.dl
    ].find(
        value =>
            typeof value === 'string' &&
            /^https?:\/\//i.test(value)
    )

    if (!url) {
        throw new Error(`${name} sin enlace`)
    }

    return {
        name,
        url,
        headers: {
            'User-Agent': 'Mozilla/5.0'
        }
    }
}

function linkResolvers(
    videoId: string,
    url: string,
    cancel: AbortSignal
) {
    const encoded = encodeURIComponent(url)
    const sylphyKey = process.env.SYLPHY_KEY || 'Stephany'

    const resolvers = [
        {
            name: 'Stephany',

            run: () =>
                apiLink(
                    'Stephany',
                    `${STEPHANY_API}/dl/ytmp3?url=${encoded}`,
                    cancel
                )
        },

        {
            name: 'Stephany audio',

            run: () =>
                apiLink(
                    'Stephany audio',
                    `${STEPHANY_API}/dl/ytaudio?url=${encoded}`,
                    cancel
                )
        },

        {
            name: 'Y2meta',

            run: async (): Promise<Link> => ({
                name: 'Y2meta',
                url: (
                    await y2mate(videoId, 'mp3')
                ).url,
                headers: y2mateHeaders
            })
        },

        {
            name: 'Stellar',

            run: async (): Promise<Link> => ({
                name: 'Stellar',
                url: `${API}?format=mp3&url=${encoded}`,
                headers
            })
        }
    ]

    resolvers.push({
        name: 'Sylphy',

        run: () =>
            apiLink(
                'Sylphy',
                `${SYLPHY_API}/download/ytdl?mode=audio&url=${encoded}&api_key=${encodeURIComponent(sylphyKey)}`,
                cancel
            )
    })

    return resolvers
}

async function getInteractiveAudioLink(
    videoId: string
): Promise<string | null> {
    const url = `https://www.youtube.com/watch?v=${videoId}`
    const cancel = new AbortController()

    const resolvers = linkResolvers(
        videoId,
        url,
        cancel.signal
    )

    const attempts = resolvers.map(async resolver => {
        try {
            const link = await resolver.run()

            if (!link.url.startsWith('https://')) {
                throw new Error('URL inválida')
            }

            return link.url
        } catch {
            return null
        }
    })

    try {
        const results = await Promise.all(attempts)

        const valid = results.find(
            value =>
                typeof value === 'string' &&
                value.startsWith('https://')
        )

        return valid || null
    } finally {
        cancel.abort()
    }
}

async function downloadLink(
    link: Link,
    file: string,
    cancel: AbortSignal
) {
    const signal = AbortSignal.any([
        cancel,
        AbortSignal.timeout(TRANSFER_TIMEOUT)
    ])

    const response = await axios.get(link.url, {
        headers: link.headers,
        responseType: 'stream',
        timeout: 30000,
        signal,
        maxRedirects: 10,
        validateStatus: () => true
    })

    return saveAudioResponse(
        response,
        file,
        link.name,
        signal
    )
}

let localDownloads = 0

async function downloadLocal(
    url: string,
    file: string,
    cancel: AbortSignal
) {
    const signal = AbortSignal.any([
        cancel,
        AbortSignal.timeout(TRANSFER_TIMEOUT)
    ])

    const child = spawn(
        process.env.YAE_YTDLP || 'yt-dlp',
        [
            '--ignore-config',
            '--no-playlist',
            '--no-progress',
            '--no-warnings',
            '--js-runtimes',
            'node',
            '--socket-timeout',
            '12',
            '--retries',
            '1',
            '--fragment-retries',
            '1',
            '--abort-on-unavailable-fragments',
            '--concurrent-fragments',
            '4',
            '-f',
            'bestaudio[ext=m4a]/bestaudio',
            '-o',
            '-',
            '--',
            url
        ],
        {
            shell: false,
            windowsHide: true,
            stdio: [
                'ignore',
                'pipe',
                'ignore'
            ],
            signal
        }
    )

    const closed = new Promise<void>(
        (resolve, reject) => {
            child.once('error', reject)

            child.once(
                'close',
                code =>
                    code === 0
                        ? resolve()
                        : reject(
                            new Error(
                                'yt-dlp sin audio'
                            )
                        )
            )
        }
    )

    const copy = saveAudioStream(
        child.stdout,
        file,
        'yt-dlp',
        undefined,
        undefined,
        0,
        signal
    )

    const [status, result] =
        await Promise.allSettled([
            closed,
            copy.catch(error => {
                child.kill()
                throw error
            })
        ])

    if (status.status === 'rejected') {
        throw status.reason
    }

    if (result.status === 'rejected') {
        throw result.reason
    }

    return result.value
}

async function toOgg(
    input: string,
    output: string
) {
    const convert = (
        codec: string[]
    ) =>
        new Promise<void>(
            (resolve, reject) => {
                const child = spawn(
                    process.env.FFMPEG_PATH || 'ffmpeg',
                    [
                        '-v',
                        'error',
                        '-y',
                        '-i',
                        input,
                        '-vn',
                        ...codec,
                        '-f',
                        'ogg',
                        output
                    ],
                    {
                        stdio: 'ignore',
                        signal: AbortSignal.timeout(
                            TRANSFER_TIMEOUT
                        )
                    }
                )

                child.once('error', reject)

                child.once(
                    'close',
                    code =>
                        code === 0
                            ? resolve()
                            : reject(
                                new Error(
                                    'ffmpeg no pudo convertir el audio'
                                )
                            )
                )
            }
        )

    await convert(['-c:a', 'copy'])
        .catch(() =>
            convert([
                '-c:a',
                'libopus',
                '-b:a',
                '64k'
            ])
        )
}

async function toVoiceNote(
    input: string,
    output: string
) {
    await new Promise<void>(
        (resolve, reject) => {
            const child = spawn(
                process.env.FFMPEG_PATH || 'ffmpeg',
                [
                    '-v',
                    'error',
                    '-y',
                    '-i',
                    input,
                    '-vn',
                    '-ac',
                    '1',
                    '-ar',
                    '48000',
                    '-c:a',
                    'libopus',
                    '-b:a',
                    '48k',
                    '-f',
                    'ogg',
                    output
                ],
                {
                    stdio: 'ignore',
                    signal: AbortSignal.timeout(
                        TRANSFER_TIMEOUT
                    )
                }
            )

            child.once('error', reject)

            child.once(
                'close',
                code =>
                    code === 0
                        ? resolve()
                        : reject(
                            new Error(
                                'ffmpeg no pudo crear la nota de voz'
                            )
                        )
            )
        }
    )
}

async function downloadWithFallback(
    videoId: string
): Promise<CachedAudio> {
    const file = join(
        tmpdir(),
        `${randomUUID()}.audio`
    )

    const url =
        `https://www.youtube.com/watch?v=${videoId}`

    const errors: string[] = []

    const reason = (error: any) =>
        error?.code ||
        error?.message ||
        'error'

    const cancel = new AbortController()

    const attempt = async (
        name: string,
        download: (
            part: string
        ) => ReturnType<
            typeof saveAudioStream
        >
    ) => {
        const part =
            `${file}.${name.replace(/\W/g, '')}`

        try {
            const audio =
                await download(part)

            cancel.signal.throwIfAborted()

            cancel.abort()

            await fs.rename(
                part,
                file
            )

            return audio
        } catch (error) {
            await fs
                .unlink(part)
                .catch(() => {})

            errors.push(
                `${name}: ${reason(error)}`
            )

            throw error
        }
    }

    const attempts =
        linkResolvers(
            videoId,
            url,
            cancel.signal
        ).map(
            ({ name, run }) =>
                attempt(
                    name,
                    async part => {
                        const link =
                            await run()

                        cancel.signal
                            .throwIfAborted()

                        return downloadLink(
                            link,
                            part,
                            cancel.signal
                        )
                    }
                )
        )

    if (
        process.env.YAE_YTDLP !==
        'off'
    ) {
        const remote =
            Promise.allSettled([
                ...attempts
            ])

        attempts.push(
            attempt(
                'yt-dlp',
                async part => {
                    await Promise.race([
                        remote,
                        sleep(
                            LOCAL_DELAY,
                            undefined,
                            {
                                signal:
                                    cancel.signal
                            }
                        )
                    ])

                    cancel.signal
                        .throwIfAborted()

                    if (
                        localDownloads >= 2
                    ) {
                        throw new Error(
                            'yt-dlp ocupado'
                        )
                    }

                    localDownloads++

                    try {
                        return await downloadLocal(
                            url,
                            part,
                            cancel.signal
                        )
                    } finally {
                        localDownloads--
                    }
                }
            )
        )
    }

    const save = async (
        audio: Awaited<
            ReturnType<
                typeof saveAudioStream
            >
        >
    ) => {
        if (
            audio.extension !==
            'webm'
        ) {
            return playAudioCache.store(
                videoId,
                file,
                audio.mimetype,
                audio.extension
            )
        }

        const ogg =
            `${file}.ogg`

        await toOgg(
            file,
            ogg
        )

        await fs.rename(
            ogg,
            file
        )

        return playAudioCache.store(
            videoId,
            file,
            'audio/ogg; codecs=opus',
            'ogg'
        )
    }

    try {
        const winner =
            await Promise.any(
                attempts
            ).catch(() => null)

        if (winner) {
            return await save(
                winner
            )
        }

        throw new Error(
            `Ningún proveedor entregó audio válido (${errors.join(' | ')})`
        )
    } catch (error) {
        await fs
            .unlink(file)
            .catch(() => {})

        throw error
    }
}

async function acquireAudio(
    videoId: string
): Promise<CachedAudio> {
    const cached =
        await playAudioCache.acquire(
            videoId
        )

    if (cached) {
        return cached
    }

    let pending =
        pendingDownloads.get(
            videoId
        )

    if (!pending) {
        pending = {
            promise:
                downloadWithFallback(
                    videoId
                ),
            waiters: 0
        }

        pendingDownloads.set(
            videoId,
            pending
        )

        void pending.promise.then(
            () => {
                if (
                    pendingDownloads.get(
                        videoId
                    ) === pending
                ) {
                    pendingDownloads.delete(
                        videoId
                    )
                }
            },
            () => {
                if (
                    pendingDownloads.get(
                        videoId
                    ) === pending
                ) {
                    pendingDownloads.delete(
                        videoId
                    )
                }
            }
        )
    }

    const firstWaiter =
        pending.waiters++ === 0

    const audio =
        await pending.promise

    if (!firstWaiter) {
        audio.references++
    }

    return audio
}

const section = (
    primitive: any
) => ({
    __typename:
        'GenAIUnifiedResponseSection',

    view_model: {
        __typename:
            'GenAISingleLayoutViewModel',

        primitive
    }
})

function crearReproductor(
    data: {
        title: string
        channel: string
        thumbnail: string
        audio: string
        duration: number
        views: any
        youtube: string
    }
) {
    const title =
        escapeHtml(data.title)

    const channel =
        escapeHtml(data.channel)

    const thumbnail =
        escapeHtml(data.thumbnail)

    const audio =
        escapeHtml(data.audio)

    const youtube =
        escapeHtml(data.youtube)

    const duration =
        formatTime(data.duration)

    const html = String.raw`
<style>
*{
-webkit-tap-highlight-color:transparent;
-webkit-user-select:none;
user-select:none;
-webkit-touch-callout:none;
box-sizing:border-box
}

body{
margin:0;
background:transparent;
font-family:Arial,sans-serif;
color:#fff;
touch-action:manipulation
}

.player{
width:100%;
max-width:620px;
margin:auto;
padding:16px
}

.card{
background:rgba(255,255,255,.06);
backdrop-filter:blur(18px);
-webkit-backdrop-filter:blur(18px);
border:1px solid rgba(255,255,255,.14);
border-radius:20px;
overflow:hidden;
box-shadow:0 10px 40px rgba(0,0,0,.35)
}

.header{
padding:18px;
display:flex;
align-items:center;
gap:15px
}

.cover{
width:84px;
height:84px;
border-radius:15px;
object-fit:cover;
background:rgba(255,255,255,.08);
box-shadow:0 6px 25px rgba(0,0,0,.4)
}

.info{
flex:1;
min-width:0
}

.brand{
font-size:10px;
letter-spacing:1.7px;
color:rgba(255,255,255,.45);
margin-bottom:7px
}

.title{
font-size:18px;
font-weight:bold;
white-space:nowrap;
overflow:hidden;
text-overflow:ellipsis
}

.channel{
font-size:12px;
color:rgba(255,255,255,.48);
margin-top:5px;
white-space:nowrap;
overflow:hidden;
text-overflow:ellipsis
}

.meta{
padding:0 18px 12px;
font-size:10px;
color:rgba(255,255,255,.4)
}

.progress{
padding:0 18px
}

input[type=range]{
appearance:none;
-webkit-appearance:none;
width:100%;
height:4px;
border-radius:10px;
background:rgba(255,255,255,.18);
outline:none
}

input[type=range]::-webkit-slider-thumb{
appearance:none;
-webkit-appearance:none;
width:14px;
height:14px;
border-radius:50%;
background:#fff;
box-shadow:0 0 12px rgba(255,255,255,.6)
}

input[type=range]::-moz-range-thumb{
width:14px;
height:14px;
border:0;
border-radius:50%;
background:#fff
}

.times{
display:flex;
justify-content:space-between;
font-size:10px;
color:rgba(255,255,255,.4);
margin-top:7px
}

.controls{
display:flex;
justify-content:center;
align-items:center;
gap:14px;
padding:16px 18px
}

button{
border:0;
outline:0;
color:#fff;
background:rgba(255,255,255,.08);
width:43px;
height:43px;
border-radius:50%;
font-size:16px
}

.play{
width:60px;
height:60px;
font-size:22px;
background:linear-gradient(135deg,#6c5ce7,#a66cff);
box-shadow:0 6px 22px rgba(108,92,231,.4)
}

.volume{
display:flex;
align-items:center;
gap:10px;
padding:0 18px 15px
}

.volume-icon{
font-size:13px;
opacity:.55
}

.actions{
display:flex;
gap:8px;
padding:0 18px 18px
}

.action{
width:auto;
height:38px;
border-radius:10px;
flex:1;
font-size:11px
}

.footer{
text-align:center;
font-size:9px;
letter-spacing:1px;
color:rgba(255,255,255,.3);
padding:0 18px 17px
}
</style>

<div class="player">
<div class="card">

<div class="header">

<img
class="cover"
src="${thumbnail}"
id="cover"
>

<div class="info">

<div class="brand">
𖫨𖫨🪷 YAE MIKU BOT
</div>

<div class="title">
${title}
</div>

<div class="channel">
${channel}
</div>

</div>
</div>

<div class="meta">
🍓 YouTube · ${duration}
</div>

<div class="progress">

<input
id="progress"
type="range"
min="0"
max="100"
value="0"
>

<div class="times">
<span id="current">00:00</span>
<span id="duration">${duration}</span>
</div>

</div>

<div class="controls">

<button onclick="backward()">
↶
</button>

<button
class="play"
id="play"
onclick="toggle()"
>
▶
</button>

<button onclick="forward()">
↷
</button>

</div>

<div class="volume">

<span class="volume-icon">
🔊
</span>

<input
id="volume"
type="range"
min="0"
max="1"
step=".01"
value="1"
>

</div>

<div class="actions">

<button
class="action"
onclick="openAudio()"
>
♫ MP3
</button>

<button
class="action"
onclick="openYoutube()"
>
▶ YouTube
</button>

</div>

<div class="footer">
ABRAHAN-M
</div>

</div>
</div>

<audio
id="audio"
preload="metadata"
src="${audio}"
></audio>

<script>

const audio =
document.getElementById('audio')

const progress =
document.getElementById('progress')

const volume =
document.getElementById('volume')

const play =
document.getElementById('play')

const current =
document.getElementById('current')

const durationEl =
document.getElementById('duration')

function formatTime(sec){

sec=Math.floor(
Number(sec)||0
)

const m=Math.floor(
sec/60
)

const s=sec%60

return String(m).padStart(2,'0')
+':'
+String(s).padStart(2,'0')

}

function toggle(){

if(audio.paused){

audio.play()
.then(()=>{
play.textContent='Ⅱ'
})
.catch(()=>{})

}else{

audio.pause()

play.textContent='▶'

}

}

function backward(){

audio.currentTime=
Math.max(
0,
audio.currentTime-10
)

}

function forward(){

audio.currentTime=
Math.min(
audio.duration||0,
audio.currentTime+10
)

}

audio.addEventListener(
'loadedmetadata',
()=>{

if(audio.duration){

durationEl.textContent=
formatTime(
audio.duration
)

}

})

audio.addEventListener(
'timeupdate',
()=>{

if(audio.duration){

progress.value=
(audio.currentTime/
audio.duration)*100

current.textContent=
formatTime(
audio.currentTime
)

}

})

audio.addEventListener(
'play',
()=>{
play.textContent='Ⅱ'
})

audio.addEventListener(
'pause',
()=>{
play.textContent='▶'
})

audio.addEventListener(
'ended',
()=>{
play.textContent='▶'
progress.value=0
})

progress.addEventListener(
'input',
()=>{

if(audio.duration){

audio.currentTime=
(Number(progress.value)/100)
*audio.duration

}

})

volume.addEventListener(
'input',
()=>{

audio.volume=
Number(volume.value)

})

function openAudio(){

window.open(
'${audio}',
'_blank'
)

}

function openYoutube(){

window.open(
'${youtube}',
'_blank'
)

}

document.addEventListener(
'pointerdown',
event=>{
event.stopPropagation()
},
{passive:true}
)

</script>
`

    const juego = section({
        __typename:
            'GenAIaeacdsnwHtmlPrimitive',

        payload: html,

        trusted_sources: [
            'nixel.dev'
        ]
    })

    const titulo =
        `🎵 ${data.title}`

    const pasos = [
        {
            __typename:
                'GenAIStepThoughtEntry',

            header:
                'Reproductor',

            body:
                'Controla la canción desde el reproductor interactivo.'
        }
    ]

    const unified = {
        __typename:
            'GenAIUnifiedResponse',

        response_id:
            randomUUID(),

        sections: [
            section({
                __typename:
                    'GenAIMarkdownTextUXPrimitive',

                text: ''
            }),

            section({
                __typename:
                    'GenAIBotProgressStatusPrimitive',

                title: titulo,

                is_in_progress:
                    false,

                icon:
                    'THINKING'
            }),

            juego
        ],

        embedded_screens: [
            {
                __typename:
                    'FOAUnifiedResponseEmbeddedScreen',

                title:
                    'Yae Music',

                content: [
                    {
                        __typename:
                            'FOAEmbeddedScreenContentTabbed',

                        tabs: [
                            {
                                __typename:
                                    'FOAUnifiedResponseTab',

                                id:
                                    'player',

                                tab_header:
                                    '🎵 Reproductor',

                                sections: [
                                    juego
                                ],

                                step_entries: []
                            }
                        ]
                    }
                ]
            }
        ]
    }

    return {
        botForwardedMessage: {
            message: {
                richResponseMessage: {
                    messageType: 1,

                    unifiedResponse: {
                        data:
                            Buffer.from(
                                JSON.stringify(
                                    unified
                                )
                            )
                    },

                    contextInfo: {
                        forwardingScore: 3,

                        isForwarded:
                            true,

                        forwardedAiBotMessageInfo: {
                            botJid:
                                '259786046210223@bot'
                        },

                        forwardOrigin:
                            4
                    }
                },

                messageContextInfo: {
                    botMetadata: {
                        progressIndicatorMetadata: {
                            progressDescription:
                                titulo,

                            stepsMetadata:
                                pasos.map(
                                    p => ({
                                        statusTitle:
                                            p.header,

                                        statusBody:
                                            p.body,

                                        status: 3
                                    })
                                )
                        }
                    }
                }
            }
        }
    }
}

export default async function (
    sock: any,
    msg: any,
    extra: any,
    db: any,
    rawMessage?: any
) {
    const text =
        (extra.args || [])
            .join(' ')
            .trim()

    if (!text) {
        return msg.reply(
            `🍓 𝙴𝚂𝙲𝚁𝙸𝙱𝙴 𝙴𝙻 𝙽𝙾𝙼𝙱𝚁𝙴 𝙾 𝚄𝚁𝙻 𝙳𝙴 𝙻𝙰 𝙲𝙰𝙽𝙲𝙸Ó𝙽\n\n` +
            `𝙴𝙹𝙴𝙼𝙿𝙻𝙾\n` +
            `> ${global.prefix[0]}play Oh Klahoma`
        )
    }

    const key =
        `${extra.command}:${msg.from}:${msg.sender}:${getVideoId(text) || text.toLowerCase()}`

    if (processing.has(key)) {
        return msg.reply(
            '🍥 Esta descarga ya está en proceso.'
        )
    }

    processing.add(key)

    const quoted =
        rawMessage ?? msg

    let audioAsset:
        CachedAudio | undefined

    const isVoice =
        extra.command === 'playaudio'

    let voiceFile = ''

    try {
        const directId =
            getVideoId(text)

        let video: any

        const early =
            directId
                ? acquireAudio(directId)
                : undefined

        early?.catch(() => {})

        if (directId) {
            video =
                await videoInfo(
                    directId
                ).catch(
                    () => ({
                        url:
                            `https://youtu.be/${directId}`
                    })
                )
        } else {
            video =
                await firstVideo(
                    text
                )
        }

        if (!video) {
            return msg.reply(
                '🍥 𝙽𝙾 𝙴𝙽𝙲𝙾𝙽𝚃𝚁É 𝚅Í𝙳𝙴𝙾𝚂 𝙿𝙰𝚁𝙰 𝙴𝚂𝙰 𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰 ❀'
            )
        }

        const videoId =
            directId ||
            getVideoId(
                video.url || ''
            )

        if (!videoId) {
            throw new Error(
                'No se pudo obtener el ID del video'
            )
        }

        const url =
            `https://www.youtube.com/watch?v=${videoId}`

        const title =
            video.title ||
            'YouTube Audio'

        const channel =
            video.autor ||
            video.author?.name ||
            'Desconocido'

        const duration =
            video.duration ||
            video.duracion ||
            video.timestamp ||
            'N/A'

        const views =
            video.views ||
            video.vistas ||
            'N/A'

        const thumbnail =
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

        const seconds =
            String(duration)
                .split(':')
                .reduce(
                    (total, part) =>
                        total * 60 +
                        Number(part),
                    0
                )

        const download =
            early ??
            acquireAudio(
                videoId
            )

        download.catch(() => {})

        let playbackUrl:
            string | null = null

        try {
            playbackUrl =
                await getInteractiveAudioLink(
                    videoId
                )
        } catch {
            playbackUrl = null
        }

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

        const infoPromise =
            sock.sendMessage(
                msg.from,
                {
                    image: {
                        url: thumbnail
                    },

                    caption:
                        infoText
                },
                {
                    quoted
                }
            ).catch(
                async (
                    error: unknown
                ) => {
                    console.error(
                        '[PLAY] No se pudo enviar la información:',
                        error
                    )

                    await msg.reply(
                        infoText
                    )
                }
            ).catch(() => {})

        audioAsset =
            await download

        if (isVoice) {
            voiceFile =
                `${audioAsset.file}.${Date.now()}.voz.ogg`

            await toVoiceNote(
                audioAsset.file,
                voiceFile
            )
        }

        await sock.sendMessage(
            msg.from,
            {
                audio: {
                    url:
                        voiceFile ||
                        audioAsset.file
                },

                mimetype:
                    voiceFile
                        ? 'audio/ogg; codecs=opus'
                        : audioAsset.mimetype,

                fileName:
                    `${cleanTitle(title)}.${voiceFile ? 'ogg' : audioAsset.extension}`,

                seconds:
                    seconds ||
                    undefined,

                ptt:
                    isVoice
            },
            {
                quoted,

                mediaUploadTimeoutMs:
                    12 * 60 * 60 * 1000
            }
        )

        if (playbackUrl) {
            try {
                await sock.relayMessage(
                    msg.from,
                    crearReproductor({
                        title,
                        channel,
                        thumbnail,
                        audio:
                            playbackUrl,
                        duration:
                            seconds,
                        views,
                        youtube:
                            url
                    }),
                    {}
                )
            } catch (error) {
                console.error(
                    '[PLAY] No se pudo enviar el reproductor:',
                    error
                )
            }
        }

        await infoPromise

    } catch (error: any) {
        console.error(
            '[PLAY] Error:',
            error.message
        )

        await msg.reply(
            `🍥 No se pudo descargar o enviar el audio.\n\n${error.message}`
        )

    } finally {
        processing.delete(key)

        if (voiceFile) {
            await fs
                .unlink(voiceFile)
                .catch(() => {})
        }

        if (audioAsset) {
            await playAudioCache.release(
                audioAsset
            )
        }
    }
}
```
