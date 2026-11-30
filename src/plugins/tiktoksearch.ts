
import axios from 'axios';

export const command = ['tiktoksearch', 'ttsearch', 'tts'];
export const category = 'descargas';
export const description = 'Busca videos en TikTok y envía los primeros 5 resultados.';

const API = 'https://www.tikwm.com';
const MAX_VIDEOS = 5;
const MAX_BYTES = 50 * 1024 * 1024;

const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Referer': 'https://www.tikwm.com/'
};

function absoluteUrl(value: unknown): string | null {
    if (typeof value !== 'string' || !value.trim()) {
        return null;
    }

    try {
        const url = new URL(value, API);

        if (!['http:', 'https:'].includes(url.protocol)) {
            return null;
        }

        return url.href;
    } catch {
        return null;
    }
}

function formatNumber(value: unknown): string {
    const number = Number(value ?? 0);

    return Number.isFinite(number)
        ? number.toLocaleString('es-CO')
        : '0';
}

async function searchTikTok(query: string): Promise<any[]> {
    const params = new URLSearchParams({
        keywords: query,
        count: String(MAX_VIDEOS),
        cursor: '0',
        web: '1',
        hd: '1'
    });

    const { data } = await axios.post(
        `${API}/api/feed/search`,
        params.toString(),
        {
            timeout: 45000,
            headers: {
                ...headers,
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        }
    );

    if (Number(data?.code) !== 0) {
        throw new Error(
            data?.msg || 'TikWM rechazó la búsqueda'
        );
    }

    const videos = data?.data?.videos;

    if (!Array.isArray(videos)) {
        return [];
    }

    return videos
        .filter((video: any) => video && typeof video === 'object')
        .slice(0, MAX_VIDEOS);
}

async function getDownloadUrl(video: any): Promise<string | null> {
    const direct = absoluteUrl(
        video?.hdplay || video?.play || video?.wmplay
    );

    if (direct) {
        return direct;
    }

    const username =
        typeof video?.author?.unique_id === 'string'
            ? video.author.unique_id
            : '';

    const id = String(video?.video_id || video?.id || '');

    if (!username || !/^\d+$/.test(id)) {
        return null;
    }

    const tiktokUrl =
        `https://www.tiktok.com/@${encodeURIComponent(username)}/video/${id}`;

    const { data } = await axios.get(`${API}/api/`, {
        params: {
            url: tiktokUrl,
            hd: 1
        },
        headers,
        timeout: 45000
    });

    if (Number(data?.code) !== 0 || !data?.data) {
        return null;
    }

    return absoluteUrl(
        data.data.hdplay ||
        data.data.play ||
        data.data.wmplay
    );
}

async function downloadVideo(url: string): Promise<Buffer> {
    const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 90000,
        maxRedirects: 5,
        maxContentLength: MAX_BYTES,
        maxBodyLength: MAX_BYTES,
        headers: {
            'User-Agent': headers['User-Agent'],
            'Accept': '*/*',
            'Referer': API
        }
    });

    const buffer = Buffer.from(response.data);

    if (buffer.length < 1024 || buffer.length > MAX_BYTES) {
        throw new Error('Tamaño de video no permitido');
    }

    const contentType = String(
        response.headers['content-type'] || ''
    ).toLowerCase();

    if (
        contentType.includes('application/json') ||
        contentType.includes('text/html')
    ) {
        throw new Error('TikWM devolvió una respuesta que no es video');
    }

    return buffer;
}

export default async function (
    sock: any,
    msg: any,
    extra: any,
    db: any
) {
    const query = (extra?.args || []).join(' ').trim();

    if (!query) {
        return msg.reply(
            `ᅟㅤ 𓈒    |꛱ ᷼ |꛱ ᷼ |ㅤֵㅤ  ̄ 𐇽 🍓 ㅤ࣫ㅤ|꛱ ᷼ |꛱ ᷼ |ㅤ 𓈒\n\n` +
            `${global.namebot}\n` +
            `𐴲੭  ˙ 𓂃  🍥  𓂃  ˙\n\n` +
            `🍓͜ᩧ𑂳ᰍ  𝚃𝙸𝙺𝚃𝙾𝙺\n\n` +
            `🪷 𝙴𝚂𝙲𝚁𝙸𝙱𝙴 𝙰𝙻𝙶𝙾 𝙿𝙰𝚁𝙰 𝙱𝚄𝚂𝙲𝙰𝚁\n\n` +
            `𝙴𝙹𝙴𝙼𝙿𝙻𝙾\n` +
            `> ${global.prefix[0]}ttsearch rizos\n\n` +
            `ꨄ︎ ${global.nmcreador}`
        );
    }

    try {
        await msg.reply(
            `ᅟㅤ 𓈒    |꛱ ᷼ |꛱ ᷼ |ㅤֵㅤ  ̄ 𐇽 🍓 ㅤ࣫ㅤ|꛱ ᷼ |꛱ ᷼ |ㅤ 𓈒\n\n` +
            `${global.namebot}\n` +
            `𐴲੭  ˙ 𓂃  🍥  𓂃  ˙\n\n` +
            `🍓͜ᩧ𑂳ᰍ  𝚃𝙸𝙺𝚃𝙾𝙺\n\n` +
            `🪷 𝙱𝚄𝚂𝙲𝙰𝙽𝙳𝙾 𝚅Í𝙳𝙴𝙾𝚂...\n\n` +
            `𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰 ── ${query}\n\n` +
            `ꨄ︎ ${global.nmcreador}`
        );

        const videos = await searchTikTok(query);

        if (!videos.length) {
            return msg.reply(
                `⚠︎ 𝙽𝙾 𝙴𝙽𝙲𝙾𝙽𝚃𝚁É 𝚅Í𝙳𝙴𝙾𝚂 𝙿𝙰𝚁𝙰 𝙴𝚂𝙰 𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰`
            );
        }

        let sent = 0;

        for (let i = 0; i < videos.length; i++) {
            const video = videos[i];

            const author = video.author || {};
            const stats = video.stats || {};

            const title =
                String(video.title || video.desc || 'Sin título');

            const username =
                author.unique_id ||
                author.username ||
                author.nickname ||
                'Desconocido';

            const nickname = author.nickname || username;

            const views = formatNumber(
                video.play_count ?? stats.views ?? stats.plays
            );

            const likes = formatNumber(
                video.digg_count ?? stats.likes
            );

            const comments = formatNumber(
                video.comment_count ?? stats.comments
            );

            const shares = formatNumber(
                video.share_count ?? stats.shares
            );

            const caption =
                `ᅟㅤ 𓈒    |꛱ ᷼ |꛱ ᷼ |ㅤֵㅤ  ̄ 𐇽 🍓 ㅤ࣫ㅤ|꛱ ᷼ |꛱ ᷼ |ㅤ 𓈒\n\n` +
                `${global.namebot}\n` +
                `𐴲੭  ˙ 𓂃  🍥  𓂃  ˙\n\n` +
                `🍓͜ᩧ𑂳ᰍ  𝚃𝙸𝙺𝚃𝙾𝙺\n\n` +
                `🪷 𝚁𝙴𝚂𝚄𝙻𝚃𝙰𝙳𝙾 ${i + 1}/${videos.length}\n\n` +
                `🪷 𝚃Í𝚃𝚄𝙻𝙾 ── ${title}\n` +
                `🍥 𝙰𝚄𝚃𝙾𝚁 ── ${nickname}\n` +
                `> 𝚄𝚂𝚄𝙰𝚁𝙸𝙾 ── @${username}\n` +
                `> 𝙳𝚄𝚁𝙰𝙲𝙸Ó𝙽 ── ${video.duration || 'N/A'}\n` +
                `> 𝚅𝙸𝚂𝚃𝙰𝚂 ── ${views}\n` +
                `> 𝙻𝙸𝙺𝙴𝚂 ── ${likes}\n` +
                `> 𝙲𝙾𝙼𝙴𝙽𝚃𝙰𝚁𝙸𝙾𝚂 ── ${comments}\n` +
                `> 𝙲𝙾𝙼𝙿𝙰𝚁𝚃𝙸𝙳𝙾𝚂 ── ${shares}\n\n` +
                `ꨄ︎ ${global.nmcreador}`;

            try {
                const url = await getDownloadUrl(video);

                if (!url) {
                    throw new Error('No hay URL de descarga');
                }

                const buffer = await downloadVideo(url);

                await sock.sendMessage(
                    msg.from,
                    {
                        video: buffer,
                        mimetype: 'video/mp4',
                        caption
                    },
                    { quoted: msg }
                );

                sent++;
            } catch (error: any) {
                console.error(
                    `[TIKTOK SEARCH] Video ${i + 1}:`,
                    error?.message || error
                );

                await msg.reply(
                    `⚠︎ 𝙽𝙾 𝙿𝚄𝙳𝙴 𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰𝚁 𝙴𝙻 𝚅Í𝙳𝙴𝙾 ${i + 1}`
                );
            }
        }

        if (!sent) {
            await msg.reply(
                `⚠︎ 𝙽𝙾 𝙵𝚄𝙴 𝙿𝙾𝚂𝙸𝙱𝙻𝙴 𝙴𝙽𝚅𝙸𝙰𝚁 𝙻𝙾𝚂 𝚅Í𝙳𝙴𝙾𝚂`
            );
        }
    } catch (error: any) {
        console.error(
            '[TIKTOK SEARCH]',
            error?.response?.status ||
            error?.message ||
            error
        );

        await msg.reply(
            `⚠︎ 𝙾𝙲𝚄𝚁𝚁𝙸Ó 𝚄𝙽 𝙴𝚁𝚁𝙾𝚁 𝙰𝙻 𝙱𝚄𝚂𝙲𝙰𝚁 𝙴𝙽 𝚃𝙸𝙺𝚃𝙾𝙺`
        );
    }
}
