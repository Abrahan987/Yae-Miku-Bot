import ytsearch from 'yt-search';
import axios from 'axios';
import { createWriteStream, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const command = ['play2', 'mp4', 'ytmp4', 'ytvideo', 'playvideo'];
export const category = 'descargas';
export const description = 'Busca y descarga videos de YouTube en formato MP4.';
const SAVETUBE_API = 'https://yae-media-api.onrender.com/mp4';
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;
const VIDEO_TIMEOUT_MS = 120_000;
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

async function describeVideo(videoId: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            ytsearch({ videoId }).catch(() => null),
            new Promise<null>(resolve => {
                timer = setTimeout(() => resolve(null), 2500);
                timer.unref?.();
            })
        ]);
    } finally {
        clearTimeout(timer);
    }
}

async function downloadVideo(videoId: string, file: string): Promise<void> {
    const signal = AbortSignal.timeout(VIDEO_TIMEOUT_MS);
    try {
        const response = await axios.get(SAVETUBE_API, {
            params: { url: 'https://youtu.be/' + videoId },
            responseType: 'stream',
            timeout: VIDEO_TIMEOUT_MS,
            signal,
            maxRedirects: 0,
            headers: {
                Accept: 'video/mp4',
                'Accept-Encoding': 'identity'
            }
        });

        const stream = response.data;
        const type = String(response.headers['content-type'] || '').toLowerCase();
        const length = Number(response.headers['content-length'] || 0);
        if (!/^video\/mp4(?:\s*;|$)/.test(type) || length > MAX_VIDEO_BYTES) {
            stream.destroy();
            throw new Error('SaveTube no devolvió un MP4 válido o el video supera 150 MB');
        }

        let size = 0;
        const limiter = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
                size += chunk.length;
                if (size > MAX_VIDEO_BYTES) callback(new Error('Video superior a 150 MB'));
                else callback(null, chunk);
            }
        });
        await pipeline(stream, limiter, createWriteStream(file, { flags: 'wx' }), { signal });

        if (size < 8 || (length && !response.headers['content-encoding'] && size !== length)) {
            throw new Error('La descarga del video está incompleta');
        }

        const handle = await fs.open(file, 'r');
        try {
            const header = Buffer.alloc(8);
            const { bytesRead } = await handle.read(header, 0, header.length, 0);
            if (bytesRead !== header.length || header.toString('ascii', 4) !== 'ftyp') {
                throw new Error('SaveTube no entregó un MP4 válido');
            }
        } finally {
            await handle.close();
        }
    } catch (error: any) {
        error?.response?.data?.destroy?.();
        throw error;
    }
}

export default async function (sock: any, msg: any, extra: any, db: any) {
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

    try {
        let videoId = directId;
        let searchData: any = null;

        if (!videoId) {
            if (YOUTUBE_LINK.test(text)) {
                return msg.reply(`🍥 𝙴𝙻 𝙴𝙽𝙻𝙰𝙲𝙴 𝙳𝙴 𝚈𝙾𝚄𝚃𝚄𝙱𝙴 𝙽𝙾 𝙴𝚂 𝚅Á𝙻𝙸𝙳𝙾 ❀`);
            }

            const result = await ytsearch(text);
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

        searchData ??= await describeVideo(videoId);
        const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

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

        try {
            const thumbRes = await axios.get(thumb, {
                responseType: 'arraybuffer',
                timeout: 2500,
                signal: AbortSignal.timeout(2500),
                maxContentLength: 512 * 1024,
                maxRedirects: 0
            });
            await sock.sendMessage(
                msg.from,
                { image: Buffer.from(thumbRes.data), caption: quickInfo },
                { quoted: msg }
            );
        } catch {
            await msg.reply(quickInfo).catch(() => {});
        }

        await download;
        await sock.sendMessage(
            msg.from,
            {
                video: { url: file },
                mimetype: 'video/mp4',
                fileName: `${cleanTitle(quickTitle)}.mp4`,
                caption: quickTitle
            },
            { quoted: msg }
        );
    } catch (error: any) {
        const status = error?.response?.status;
        console.error('[PLAY2] SaveTube:', status ? `HTTP ${status}` : error?.code || error?.name || 'Error');
        if (status === 429) {
            return msg.reply('⏳ SaveTube alcanzó su límite temporal. Inténtalo más tarde.');
        }
        await msg.reply(`⚠︎ 𝙾𝙲𝚄𝚛𝚛𝙸𝚘́ 𝚞𝚗 𝚎𝚛𝚛𝚘𝚛 𝙰𝙻 𝙾𝙱𝚃𝙴𝙽𝙴𝚁 𝙴𝙻 𝚅Í𝙳𝙴𝙾`);
    } finally {
        processing.delete(requestKey);
        if (download) await download.catch(() => {});
        if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
    }
}
