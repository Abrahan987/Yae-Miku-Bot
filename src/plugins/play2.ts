import ytsearch from 'yt-search';
import axios from 'axios';
import { createWriteStream, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
    describeYaeMediaError, MAX_YAE_MEDIA_BYTES, sendYaePreview,
    WHATSAPP_UPLOAD_TIMEOUT_MS, withYaeDownload, YaeMediaError
} from '../lib/yae-media.ts';

export const command = ['play2', 'mp4', 'ytmp4', 'ytvideo', 'playvideo'];
export const category = 'descargas';
export const description = 'Busca y descarga videos de YouTube en formato MP4.';
const YOUTUBE_ID = /^[a-zA-Z0-9_-]{11}$/;
const YOUTUBE_LINK = /^(?:https?:\/\/)?(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be|www\.youtu\.be|(?:www\.)?youtube-nocookie\.com)\//i;
const processing = new Set<string>();

const cleanTitle = (title: string) => {
    return title
        .replace(/[\\/:*?"<>|]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100) || 'YouTube Video';
};

function extractVideoId(input: string): string | null {
    if (YOUTUBE_ID.test(input)) return input;
    if (!YOUTUBE_LINK.test(input)) return null;

    try {
        const url = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input);
        const id = /^(www\.)?youtu\.be$/.test(url.hostname)
            ? url.pathname.split('/')[1]
            : url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|live|embed|v)\/([\w-]{11})(?:\/|$)/)?.[1];

        return id && YOUTUBE_ID.test(id) ? id : null;
    } catch {
        return null;
    }
}

async function readVideoInfo<T>(request: Promise<T>, timeout: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            request.catch(() => null),
            new Promise<null>(resolve => {
                timer = setTimeout(() => resolve(null), timeout);
                timer.unref?.();
            })
        ]);
    } finally {
        clearTimeout(timer);
    }
}

async function getThumbnail(videoId: string): Promise<Buffer | null> {
    try {
        const response = await axios.get(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, {
            responseType: 'arraybuffer',
            timeout: 2500,
            signal: AbortSignal.timeout(2500),
            maxContentLength: 512 * 1024,
            maxRedirects: 0
        });
        return String(response.headers['content-type']).startsWith('image/') ? Buffer.from(response.data) : null;
    } catch {
        return null;
    }
}

async function downloadVideo(videoId: string, file: string): Promise<void> {
    await withYaeDownload(axios, 'mp4', videoId, async (response, signal) => {
        const type = String(response.headers['content-type'] || '').toLowerCase();
        const length = Number(response.headers['content-length'] || 0);
        const invalid = new YaeMediaError('INVALID_MP4', '⚠️ La API no devolvió un archivo MP4 válido.');
        const oversized = new YaeMediaError('SIZE_LIMIT', '⚠️ El video supera el límite de 40 MB.');
        if (length > MAX_YAE_MEDIA_BYTES) throw oversized;
        if (!/^video\/mp4(?:\s*;|$)/.test(type)) throw invalid;

        let size = 0;
        const limiter = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
                size += chunk.length;
                if (size > MAX_YAE_MEDIA_BYTES) callback(oversized);
                else callback(null, chunk);
            }
        });
        await pipeline(response.data, limiter, createWriteStream(file, { flags: 'wx' }), { signal });

        if (size < 8 || (length && !response.headers['content-encoding'] && size !== length)) {
            throw new YaeMediaError('INCOMPLETE_MP4', '⚠️ La API entregó un video incompleto.');
        }

        const handle = await fs.open(file, 'r');
        try {
            const header = Buffer.alloc(8);
            const { bytesRead } = await handle.read(header, 0, header.length, 0);
            if (bytesRead !== header.length || header.toString('ascii', 4) !== 'ftyp') throw invalid;
        } finally {
            await handle.close();
        }
    });
}

export default async function (sock: any, msg: any, extra: any, db: any, rawMessage?: any) {
    const text = (extra.args || []).join(' ').trim();

    if (!text) {
        return msg.reply(
            `🍓 𝙴𝚂𝙲𝚁𝙸𝙱𝙴 𝙴𝙻 𝙽𝙾𝙼𝙱𝚁𝙴 𝙾 𝚄𝚁𝙻 𝙳𝙴𝙻 𝚅Í𝙳𝙴𝙾\n\n` +
            `𝙴𝙹𝙴𝙼𝙿𝙻𝙾\n` +
            `> ${global.prefix[0]}play2 Oh Klahoma`
        );
    }

    if (text.length > 300) {
        return msg.reply('🍥 Escribe un nombre o URL de YouTube más corto.');
    }

    const directId = extractVideoId(text);
    const requestKey = directId ? 'id:' + directId : 'q:' + text.toLowerCase();

    if (processing.has(requestKey)) {
        return msg.reply(`𝙴𝚂𝚃𝙰 𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰 𝚈𝙰 𝙴𝚂𝚃Á 𝙴𝙽 𝙿𝚁𝙾𝙲𝙴𝚂𝙾 ❀`);
    }

    processing.add(requestKey);
    let directory: string | undefined;
    let download: Promise<void> | undefined;
    let sending = false;
    let finished = false;

    try {
        let videoId = directId;
        let searchData: any = null;

        if (!videoId) {
            if (YOUTUBE_LINK.test(text)) {
                return msg.reply(`🍥 𝙴𝙻 𝙴𝙽𝙻𝙰𝙲𝙴 𝙳𝙴 𝚈𝙾𝚄𝚃𝚄𝙱𝙴 𝙽𝙾 𝙴𝚂 𝚅Á𝙻𝙸𝙳𝙾 ❀`);
            }

            const result = await readVideoInfo(ytsearch(text), 12_000);
            if (!result) return msg.reply('⚠️ La búsqueda no respondió. Prueba con el enlace directo del video.');
            searchData = result.videos?.[0];
            if (!searchData) {
                return msg.reply(`🍥 𝙽𝙾 𝙴𝙽𝙲𝙾𝙽𝚃𝚁É 𝚅Í𝙳𝙴𝙾𝚂 𝙿𝙰𝚁𝙰 𝙴𝚂𝙰 𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰 ❀`);
            }
            videoId = extractVideoId(searchData.videoId || searchData.url || '');
        }

        if (!videoId) {
            return msg.reply(`⚠︎ 𝙽𝙾 𝙿𝚄𝙳𝙴 𝙾𝙱𝚃𝙴𝙽𝙴𝚁 𝙴𝙻 𝙸𝙳 𝙳𝙴𝙻 𝚅Í𝙳𝙴𝙾`);
        }

        directory = await fs.mkdtemp(join(tmpdir(), 'yae-play2-'));
        const file = join(directory, videoId + '.mp4');
        download = downloadVideo(videoId, file);
        void download.catch(() => {});

        const thumbnail = getThumbnail(videoId);
        searchData ??= await readVideoInfo(ytsearch({ videoId }), 2500);

        const quickTitle = searchData?.title || 'YouTube Video';
        const quickAuthor = searchData?.author?.name || 'Desconocido';

        const quickInfo =
            `ᅟㅤ 𓈒    |꛱ ᷼ |꛱ ᷼ |ㅤֵㅤ  ̄ 𐇽 🍓 ㅤ࣫ㅤ|꛱ ᷼ |꛱ ᷼ |ㅤ 𓈒\n\n` +
            `${global.namebot}\n` +
            `𐴲੭  ˙ 𓂃  🍥  𓂃  ˙\n\n` +
            `🍓͜ᩧ𑂳ᰍ  𝚈𝙾𝚄𝚃𝚄𝙱𝙴 𝚅𝙸𝙳𝙴𝙾\n\n` +
            `🪷 𝚃Í𝚃𝚄𝙻𝙾 ── ${quickTitle}\n` +
            `🍥 𝙰𝚄𝚃𝙾𝚁 ── ${quickAuthor}\n` +
            `📺 𝙵𝙾𝚁𝙼𝙰𝚃𝙾 ── MP4\n\n` +
            `𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰𝙽𝙳𝙾 𝚅Í𝙳𝙴𝙾...\n\n` +
            `ꨄ︎ ${global.nmcreador}`;

        const quoted = rawMessage ?? msg;
        void sendYaePreview(sock, msg, quoted, quickInfo, thumbnail, () => sending || finished);

        await download;
        sending = true;
        await sock.sendMessage(
            msg.from,
            {
                video: { url: file },
                mimetype: 'video/mp4',
                fileName: `${cleanTitle(quickTitle)}.mp4`,
                caption: quickTitle
            },
            { quoted, mediaUploadTimeoutMs: WHATSAPP_UPLOAD_TIMEOUT_MS }
        );
    } catch (error: any) {
        finished = true;
        console.error(sending ? '[PLAY2] Fallo al enviar a WhatsApp:' : '[PLAY2] Fallo de descarga:', error?.code || error?.name || 'Error');
        await msg.reply(describeYaeMediaError(error, sending, 'mp4')).catch(() => {});
    } finally {
        finished = true;
        processing.delete(requestKey);
        if (download) await download.catch(() => {});
        if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
    }
}
