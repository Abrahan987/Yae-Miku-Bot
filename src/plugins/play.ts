import axios from 'axios';
import ytsearch from 'yt-search';
import { LRUCache } from 'lru-cache';
import PQueue from 'p-queue';
import { createWriteStream, rmSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

export const command = ['play', 'mp3', 'ytmp3', 'ytaudio', 'playaudio'];
export const category = 'descargas';
export const description = 'Busca y descarga canciones de YouTube en formato MP3.';

const MB = 1024 * 1024;
const MAX_AUDIO_BYTES = 40 * MB;
const MAX_CACHE_BYTES = 32 * MB;
const UA = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36';
const concurrency = Math.min(4, Math.max(1, Number.parseInt(process.env.YAE_AUDIO_CONCURRENCY || '1', 10) || 1));

interface AudioLink {
    dl: string;
    title?: string;
}

interface AudioFile {
    path: string;
    bytes: number;
    refs: number;
    evicted: boolean;
    title?: string;
}

interface PendingAudio {
    promise: Promise<AudioFile>;
    waiters: number;
    file?: AudioFile;
}

interface VideoInfo {
    videoId: string;
    title?: string;
    author?: { name?: string };
    views?: number;
    seconds?: number;
    timestamp?: string;
    thumbnail?: string;
    image?: string;
}

const client = axios.create({
    httpAgent: new http.Agent({ keepAlive: true, maxSockets: 8 }),
    httpsAgent: new https.Agent({ keepAlive: true, maxSockets: 8 }),
    headers: { 'User-Agent': UA },
    maxRedirects: 4
});

const searchCache = new LRUCache<string, VideoInfo>({ max: 250, ttl: 30 * 60_000 });
const searchInflight = new Map<string, Promise<VideoInfo | null>>();
const thumbnails = new LRUCache<string, Buffer>({
    maxSize: 10 * MB,
    sizeCalculation: image => image.length,
    ttl: 30 * 60_000
});
const queue = new PQueue({ concurrency });
const inflight = new Map<string, PendingAudio>();
let temporaryDirectory: Promise<string> | undefined;
// Un solo listener para toda la vida de Yae, incluso tras recargar plugins.
const tempKey = Symbol.for('yae.play.tempDirectories');
const processState = globalThis as any;
if (!processState[tempKey]) {
    const directories = new Set<string>();
    processState[tempKey] = directories;
    process.once('exit', () => {
        for (const directory of directories) {
            try { rmSync(directory, { recursive: true, force: true }); } catch {}
        }
    });
}
const temporaryDirectories: Set<string> = processState[tempKey];

const unlinkQuietly = (file: string) => { void fs.unlink(file).catch(() => {}); };

async function cleanupStalePlayDirectories(): Promise<void> {
    let entries: string[];
    try {
        entries = await fs.readdir(tmpdir());
    } catch (error) {
        console.warn('[PLAY TEMP CLEANUP]:', error);
        return;
    }

    const now = Date.now();
    await Promise.all(entries.filter(name => name.startsWith('yae-play-')).map(async name => {
        const directory = join(tmpdir(), name);
        try {
            const stat = await fs.stat(directory);
            if (!stat.isDirectory()) return;

            const processMatch = name.match(/^yae-play-(\d+)-/);
            if (processMatch) {
                const pid = Number(processMatch[1]);
                try {
                    process.kill(pid, 0);
                    return;
                } catch (error: any) {
                    if (error?.code === 'EPERM') return;
                }
            } else if (now - stat.mtimeMs < 6 * 60 * 60 * 1000) {
                return;
            }

            await fs.rm(directory, { recursive: true, force: true });
        } catch (error) {
            console.warn('[PLAY TEMP CLEANUP]:', directory, error);
        }
    }));
}

const stalePlayCleanup = cleanupStalePlayDirectories();

async function cleanupStalePlayDirectories(): Promise<void> {
    let entries: string[];
    try {
        entries = await fs.readdir(tmpdir());
    } catch (error) {
        console.warn('[PLAY TEMP CLEANUP]:', error);
        return;
    }

    const now = Date.now();
    await Promise.all(entries.filter(name => name.startsWith('yae-play-')).map(async name => {
        const directory = join(tmpdir(), name);
        try {
            const stat = await fs.stat(directory);
            if (!stat.isDirectory()) return;

            const processMatch = name.match(/^yae-play-(\d+)-/);
            if (processMatch) {
                const pid = Number(processMatch[1]);
                try {
                    process.kill(pid, 0);
                    return;
                } catch (error: any) {
                    if (error?.code === 'EPERM') return;
                }
            } else if (now - stat.mtimeMs < 6 * 60 * 60 * 1000) {
                return;
            }

            await fs.rm(directory, { recursive: true, force: true });
        } catch (error) {
            console.warn('[PLAY TEMP CLEANUP]:', directory, error);
        }
    }));
}

const stalePlayCleanup = cleanupStalePlayDirectories();

const audioCache = new LRUCache<string, AudioFile>({
    maxSize: MAX_CACHE_BYTES,
    sizeCalculation: file => file.bytes,
    ttl: 10 * 60_000,
    ttlAutopurge: true,
    dispose: file => {
        file.evicted = true;
        if (file.refs === 0) unlinkQuietly(file.path);
    }
});

async function getTemporaryDirectory(): Promise<string> {
    temporaryDirectory ??= stalePlayCleanup
        .then(() => fs.mkdtemp(join(tmpdir(), `yae-play-${process.pid}-`)))
        .then(dir => {
        temporaryDirectories.add(dir);
        return dir;
    }).catch(error => {
        temporaryDirectory = undefined;
        throw error;
    });
    return temporaryDirectory;
}

function getVideoId(input: string): string | null {
    const text = input.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(text)) return text;
    try {
        const url = new URL(text);
        const host = url.hostname.toLowerCase();
        if (host === 'youtu.be' || host === 'www.youtu.be') {
            const id = url.pathname.split('/')[1];
            return /^[a-zA-Z0-9_-]{11}$/.test(id || '') ? id : null;
        }
        if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) return null;
        const id = url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|live|embed|v)\/([\w-]{11})/)?.[1];
        return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    } catch {
        return null;
    }
}

function validDownloadUrl(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
        const host = url.hostname.toLowerCase().replace(/\.$/, '');
        if (!host.includes('.') || host.endsWith('.localhost') || host.endsWith('.local') || isIP(host.replace(/^\[|\]$/g, ''))) return false;
        return true;
    } catch {
        return false;
    }
}

function cleanTitle(value: string): string {
    return value.replace(/[\\/:*?"<>|\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'YouTube Audio';
}

function errorText(error: any): string {
    return error?.response?.status ? `HTTP ${error.response.status}` : String(error?.code || error?.name || 'Error');
}

function isMp3(bytes: Buffer): boolean {
    if (bytes.subarray(0, 3).toString() === 'ID3') return true;
    for (let i = 0; i < bytes.length - 1; i++) {
        if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0 && (bytes[i + 1] & 0x18) !== 0x08) return true;
    }
    return false;
}

const GAPI_HOST = 'youtube-downloader-video-mp3-one-ready-file.p.rapidapi.com';
const cooldownKey = Symbol.for('yae.gapi.cooldown.v1');
const gapiState: { until: number } = ((globalThis as any)[cooldownKey] ??= { until: 0 });

async function gapi(url: string): Promise<AudioLink> {
    const key = (process.env.RAPIDAPI_KEY || 'afb6736b16msh41daa328396ecf7p1caf15jsn885cf0fe8d4b').trim();
    if (!key) throw Object.assign(new Error('RAPIDAPI_KEY no está configurada'), { code: 'GAPI_KEY_MISSING' });
    if (Date.now() < gapiState.until) throw Object.assign(new Error('GAPI está temporalmente limitado'), { code: 'GAPI_COOLDOWN' });

    let data: any;
    try {
        ({ data } = await client.get(`https://${GAPI_HOST}/youtube`, {
            params: { url, format: 'mp3' },
            timeout: 45_000,
            signal: AbortSignal.timeout(45_000),
            maxContentLength: MB,
            maxRedirects: 0,
            headers: {
                'x-rapidapi-key': key,
                'x-rapidapi-host': GAPI_HOST,
                Accept: 'application/json'
            }
        }));
    } catch (error: any) {
        if (error?.response?.status === 429) {
            const retry = error.response.headers?.['retry-after'];
            const seconds = typeof retry === 'string' && /^\d+$/.test(retry)
                ? Number(retry) : 30;
            const until = Date.now() + Math.max(15, Math.min(3600, seconds)) * 1000;
            gapiState.until = Math.max(gapiState.until, until);
        }
        throw error;
    }

    const media = Array.isArray(data?.media)
        ? data.media.find((item: any) => item?.type === 'audio' && item?.ext === 'mp3')
        : undefined;

    if (!media || !validDownloadUrl(media.url)) {
        throw new Error('GAPI no entregó un enlace MP3 válido');
    }

    return { dl: media.url, title: typeof data?.title === 'string' ? data.title : undefined };
}

async function downloadMp3(link: string, videoId: string): Promise<AudioFile> {
    const directory = await getTemporaryDirectory();
    const file = join(directory, `${videoId}-${randomUUID()}.mp3`);
    const signal = AbortSignal.timeout(100_000);
    const response = await client.get(link, {
        responseType: 'stream',
        timeout: 100_000,
        signal,
        maxRedirects: 3,
        beforeRedirect(options) {
            if (!validDownloadUrl(options.href)) throw new Error('Redirección inválida de GAPI');
        },
        headers: { Accept: 'audio/mpeg,audio/*,*/*', 'Accept-Encoding': 'identity' }
    });

    const type = String(response.headers['content-type'] || '').toLowerCase();
    const length = Number(response.headers['content-length'] || 0);
    const stream = response.data;

    if (/text\/|application\/(?:json|xml)|html/.test(type) || length > MAX_AUDIO_BYTES) {
        stream.destroy();
        throw new Error('El servidor devolvió un archivo inválido o demasiado grande');
    }

    let size = 0;
    const limiter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
            size += chunk.length;
            if (size > MAX_AUDIO_BYTES) callback(new Error('Audio superior a 40 MB'));
            else callback(null, chunk);
        }
    });

    try {
        await pipeline(stream, limiter, createWriteStream(file, { flags: 'wx' }), { signal });
        if (size < 1024) throw new Error('Audio incompleto o demasiado pequeño');
        if (length && size !== length) throw new Error('La descarga está incompleta');
        const handle = await fs.open(file, 'r');
        const header = Buffer.alloc(4096);
        let read = 0;
        try {
            const data = await handle.read(header, 0, header.length, 0);
            read = data.bytesRead;
        } finally {
            await handle.close();
        }
        if (!isMp3(header.subarray(0, read))) throw new Error('La descarga no contiene un MP3 válido');
        return { path: file, bytes: size, refs: 0, evicted: false };
    } catch (error) {
        unlinkQuietly(file);
        throw error;
    }
}

async function fetchAudio(videoId: string): Promise<AudioFile> {
    // Prepara el directorio antes de solicitar el enlace temporal.
    await getTemporaryDirectory();
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    const result = await gapi(url);
    const audio = await downloadMp3(result.dl, videoId);
    audio.title = result.title;
    console.log(`[PLAY] GAPI: audio listo (${(audio.bytes / MB).toFixed(2)} MB)`);
    return audio;
}

async function acquireAudio(videoId: string): Promise<AudioFile> {
    const saved = audioCache.get(videoId);
    if (saved && !saved.evicted) {
        saved.refs++;
        return saved;
    }

    let pending = inflight.get(videoId);
    if (!pending) {
        if (queue.size >= 20) throw new Error('Hay demasiadas descargas pendientes');
        const job = queue.add(async () => {
            const audio = await fetchAudio(videoId);
            const entry = inflight.get(videoId)!;
            // Reserva una referencia por cada solicitante ANTES de insertar en caché.
            audio.refs = entry.waiters;
            entry.file = audio;
            audioCache.set(videoId, audio);
            return audio;
        }) as Promise<AudioFile>;
        pending = { waiters: 0, promise: job };
        inflight.set(videoId, pending);
        void job.then(
            () => inflight.delete(videoId),
            () => inflight.delete(videoId)
        );
    }

    if (pending.file) pending.file.refs++;
    else pending.waiters++;
    return pending.promise;
}

function releaseAudio(audio: AudioFile): void {
    audio.refs = Math.max(0, audio.refs - 1);
    if (audio.evicted && audio.refs === 0) unlinkQuietly(audio.path);
}

async function withDeadline<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<T>(resolve => {
        timer = setTimeout(() => resolve(fallback), ms);
        timer.unref?.();
    });
    try {
        return await Promise.race([promise, deadline]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function findVideo(query: string): Promise<VideoInfo | null> {
    const id = getVideoId(query);
    const cacheKey = id ? `id:${id}` : `q:${query.toLowerCase().replace(/\s+/g, ' ')}`;
    const cached = searchCache.get(cacheKey);
    if (cached) return cached;

    const fallback: VideoInfo | null = id ? {
        videoId: id,
        title: 'YouTube Audio',
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
    } : null;
    let job = searchInflight.get(cacheKey);
    if (!job && searchInflight.size < 40) {
        job = (async () => {
            let video: VideoInfo | null;
            if (id) {
                const result = await ytsearch({ videoId: id });
                video = result?.videoId ? result as VideoInfo : null;
            } else {
                const result = await ytsearch(query);
                video = result.videos?.[0] as VideoInfo || null;
            }
            if (video) {
                searchCache.set(cacheKey, video);
                searchCache.set(`id:${video.videoId}`, video);
            }
            return video;
        })();
        searchInflight.set(cacheKey, job);
        const clear = () => { if (searchInflight.get(cacheKey) === job) searchInflight.delete(cacheKey); };
        // yt-search no permite cancelar la petición: liberamos la entrada para no bloquearla siempre.
        const timeout = setTimeout(clear, 15_000);
        timeout.unref?.();
        void job.then(() => { clearTimeout(timeout); clear(); }, () => { clearTimeout(timeout); clear(); });
    }
    if (!job) return fallback;
    return (await withDeadline(job.catch(() => null), id ? 1500 : 12_000, fallback)) || fallback;
}

const thumbnailInflight = new Map<string, Promise<Buffer | null>>();
async function getThumbnail(videoId: string): Promise<Buffer | null> {
    const cached = thumbnails.get(videoId);
    if (cached) return cached;
    const pending = thumbnailInflight.get(videoId);
    if (pending) return pending;
    if (thumbnailInflight.size >= 30) return null;
    const job = (async () => {
        try {
            const response = await client.get(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, {
                responseType: 'arraybuffer',
                timeout: 2500,
                signal: AbortSignal.timeout(2500),
                maxContentLength: 512 * 1024,
                maxRedirects: 0,
                headers: { Accept: 'image/jpeg' }
            });
            if (!String(response.headers['content-type'] || '').startsWith('image/')) return null;
            const image = Buffer.from(response.data);
            if (!image.length) return null;
            thumbnails.set(videoId, image);
            return image;
        } catch {
            return null;
        }
    })();
    thumbnailInflight.set(videoId, job);
    try {
        return await job;
    } finally {
        thumbnailInflight.delete(videoId);
    }
}

export default async function (sock: any, msg: any, extra: any, db: any) {
    const text = (extra.args || []).join(' ').trim();

    if (!text) {
        return msg.reply(
            `🍓 𝙴𝚂𝙲𝚁𝙸𝙱𝙴 𝙴𝙻 𝙽𝙾𝙼𝙱𝚁𝙴 𝙾 𝚄𝚁𝙻 𝙳𝙴 𝙻𝙰 𝙲𝙰𝙽𝙲𝙸Ó𝙽\n\n` +
            `𝙴𝙹𝙴𝙼𝙿𝙻𝙾\n` +
            `> ${global.prefix[0]}play Oh Klahoma`
        );
    }
    if (text.length > 300) return msg.reply('🍥 Escribe un nombre o URL de YouTube más corto.');

    let audio: AudioFile | undefined;
    let job: Promise<AudioFile> | undefined;
    let thumbJob: Promise<Buffer | null> | undefined;
    try {
        // Si llega una URL/ID, la petición premium empieza sin esperar metadatos.
        const id = getVideoId(text);
        if (id) {
            job = acquireAudio(id);
            void job.catch(() => {});
            thumbJob = getThumbnail(id);
        }
        const video = await findVideo(text);
        if (!video?.videoId) {
            return msg.reply(`🍥 𝙽𝙾 𝙴𝙽𝙲𝙾𝙽𝚃𝚁É 𝚅Í𝙳𝙴𝙾𝚂 𝙿𝙰𝚁𝙰 𝙴𝚂𝙰 𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰 ❀`);
        }

        job ??= acquireAudio(video.videoId);
        void job.catch(() => {});
        thumbJob ??= getThumbnail(video.videoId);

        const title = video.title || 'YouTube Audio';
        const channel = video.author?.name || 'Desconocido';
        const views = typeof video.views === 'number' ? video.views.toLocaleString('es-CO') : 'N/A';
        const infoText =
            `ᅟㅤ 𓈒    |꛱ ᷼ |꛱ ᷼ |ㅤֵㅤ  ̄ 𐇽 🍓 ㅤ࣫ㅤ|꛱ ᷼ |꛱ ᷼ |ㅤ 𓈒\n\n` +
            `${global.namebot}\n` +
            `𐴲੭  ˙ 𓂃  🍥  𓂃  ˙\n\n` +
            `🍓͜ᩧ𑂳ᰍ  𝚈𝙾𝚄𝚃𝚄𝙱𝙴\n\n` +
            `🪷 𝚃Í𝚃𝚄𝙻𝙾 ── ${title}\n` +
            `🍥 𝙲𝙰𝙽𝙰𝙻 ── ${channel}\n` +
            `🪷 𝚅𝙸𝚂𝚃𝙰𝚂 ── ${views}\n` +
            `🍥 𝙳𝚄𝚁𝙰𝙲𝙸Ó𝙽 ── ${video.timestamp || 'N/A'}\n` +
            `🪷 𝙵𝙾𝚁𝙼𝙰𝚃𝙾 ── MP3\n\n` +
            `𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰𝙽𝙳𝙾 𝙰𝚄𝙳𝙸𝙾...\n\n` +
            `ꨄ︎ ${global.nmcreador}`;

        try {
            const image = await thumbJob;
            if (image) {
                await sock.sendMessage(msg.from, { image, caption: infoText }, { quoted: msg });
            } else {
                await msg.reply(infoText).catch(() => {});
            }
        } catch {
            await msg.reply(infoText).catch(() => {});
        }

        audio = await job;
        await sock.sendMessage(
            msg.from,
            {
                audio: { url: audio.path },
                mimetype: 'audio/mpeg',
                fileName: `${cleanTitle(audio.title || title)}.mp3`,
                ptt: false
            },
            { quoted: msg }
        );
    } catch (error: any) {
        console.error('[PLAY] Fallo total:', errorText(error));
        const limit = error?.response?.status === 429 || error?.code === 'GAPI_COOLDOWN';
        const message = limit
            ? '⏳ La API alcanzó su límite temporal. Inténtalo más tarde.'
            : error?.code === 'GAPI_KEY_MISSING'
                ? '⚠︎ El administrador debe configurar RAPIDAPI_KEY.'
                : `⚠︎ 𝙾𝙲𝚄𝚁𝚁𝙸Ó 𝚄𝙽 𝙴𝚁𝚁𝙾𝚁 𝙰𝙻 𝙾𝙱𝚃𝙴𝙽𝙴𝚁 𝙴𝙻 𝙰𝚄𝙳𝙸𝙾`;
        await msg.reply(message).catch(() => {});
    } finally {
        if (audio) releaseAudio(audio);
        else if (job) void job.then(releaseAudio, () => {});
    }
}
<<<<<<< HEAD




=======
>>>>>>> 9dbcb61 (Reduce temporary storage usage)
