
import axios from 'axios';

export const command = ['tiktoksearch', 'ttsearch', 'tts'];
export const category = 'descargas';
export const description = 'Busca videos en TikTok y envía los primeros 5 resultados.';
export const needsGroupMetadata = false;

const API = 'https://api.stellarwa.xyz/search/tiktok';
const MAX_VIDEOS = 5;
const MAX_SIZE = 50 * 1024 * 1024;

const processing = new Set<string>();

const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    Accept: '*/*'
};

function validUrl(value: unknown): string | null {
    if (typeof value !== 'string') return null;

    try {
        const url = new URL(value);

        return ['http:', 'https:'].includes(url.protocol)
            ? url.href
            : null;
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
    const key = String(global.key || '').trim();

    if (!key) {
        throw new Error('No se configuró global.key');
    }

    const response = await axios.get(API, {
        params: {
            query,
            key
        },
        headers,
        timeout: 60000
    });

    const data = response.data;

    if (data?.status === false) {
        throw new Error(
            String(data?.message || 'Stellar rechazó la búsqueda')
        );
    }

    const results =
        Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.result)
                ? data.result
                : Array.isArray(data?.data?.result)
                    ? data.data.result
                    : Array.isArray(data?.data?.videos)
                        ? data.data.videos
                        : [];

    return results
        .filter((video: any) =>
            video &&
            typeof video === 'object' &&
            (validUrl(video.dl) || validUrl(video.dl_hd))
        )
        .slice(0, MAX_VIDEOS);
}

async function downloadVideo(url: string): Promise<Buffer> {
    const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 120000,
        maxRedirects: 5,
        maxContentLength: MAX_SIZE,
        maxBodyLength: MAX_SIZE,
        headers
    });

    const contentType = String(
        response.headers['content-type'] || ''
    ).toLowerCase();

    if (
        contentType.includes('text/html') ||
        contentType.includes('application/json')
    ) {
        throw new Error('El servidor no devolvió un video');
    }

    const buffer = Buffer.from(response.data);

    if (buffer.length < 1024) {
        throw new Error('El video descargado está vacío');
    }

    if (buffer.length > MAX_SIZE) {
        throw new Error('El video supera el límite permitido');
    }

    return buffer;
}

async function sendVideo(
    sock: any,
    msg: any,
    video: any,
    caption: string
): Promise<void> {
    const urls = [
        validUrl(video.dl),
        validUrl(video.dl_hd)
    ].filter((url): url is string => Boolean(url));

    if (!urls.length) {
        throw new Error('El resultado no contiene enlaces');
    }

    let lastError: unknown;

    for (const url of [...new Set(urls)]) {
        try {
            await sock.sendMessage(
                msg.from,
                {
                    video: { url },
                    mimetype: 'video/mp4',
                    caption
                },
                { quoted: msg }
            );

            return;
        } catch (error: any) {
            lastError = error;

            console.log(
                '[TIKTOK SEARCH] Envío por URL falló:',
                error?.message || error
            );
        }

        try {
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

            return;
        } catch (error: any) {
            lastError = error;

            console.log(
                '[TIKTOK SEARCH] Envío por buffer falló:',
                error?.message || error
            );
        }
    }

    throw lastError || new Error('No se pudo enviar el video');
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
            `> ${global.prefix[0]}ttsearch marin kitagawa\n\n` +
            `ꨄ︎ ${global.nmcreador}`
        );
    }

    const requestKey = `${msg.from}:${query.toLowerCase()}`;

    if (processing.has(requestKey)) {
        return msg.reply(
            '🍥 𝙴𝚂𝙰 𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰 𝚈𝙰 𝙴𝚂𝚃Á 𝙴𝙽 𝙿𝚁𝙾𝙲𝙴𝚂𝙾'
        );
    }

    processing.add(requestKey);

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
                '⚠︎ 𝙽𝙾 𝙴𝙽𝙲𝙾𝙽𝚃𝚁É 𝚅Í𝙳𝙴𝙾𝚂 𝙿𝙰𝚁𝙰 𝙴𝚂𝙰 𝙱Ú𝚂𝚀𝚄𝙴𝙳𝙰'
            );
        }

        let sent = 0;

        for (let i = 0; i < videos.length; i++) {
            const video = videos[i];

            const stats = video.stats || {};
            const author = video.author || {};

            const title = String(
                video.title || 'Sin título'
            );

            const username = String(
                author.unique_id ||
                author.username ||
                author.nickname ||
                'Desconocido'
            );

            const nickname = String(
                author.nickname || username
            );

            const views = formatNumber(
                stats.plays ?? stats.views
            );

            const likes = formatNumber(
                stats.likes
            );

            const comments = formatNumber(
                stats.comments
            );

            const shares = formatNumber(
                stats.shares
            );

            const duration = String(
                video.duration || 'N/A'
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
                `> 𝙳𝚄𝚁𝙰𝙲𝙸Ó𝙽 ── ${duration}\n` +
                `> 𝚅𝙸𝚂𝚃𝙰𝚂 ── ${views}\n` +
                `> 𝙻𝙸𝙺𝙴𝚂 ── ${likes}\n` +
                `> 𝙲𝙾𝙼𝙴𝙽𝚃𝙰𝚁𝙸𝙾𝚂 ── ${comments}\n` +
                `> 𝙲𝙾𝙼𝙿𝙰𝚁𝚃𝙸𝙳𝙾𝚂 ── ${shares}\n\n` +
                `ꨄ︎ ${global.nmcreador}`;

            try {
                await sendVideo(
                    sock,
                    msg,
                    video,
                    caption
                );

                sent++;

                console.log(
                    `[TIKTOK SEARCH] Video ${i + 1}/${videos.length} enviado`
                );
            } catch (error: any) {
                console.error(
                    `[TIKTOK SEARCH] Error en video ${i + 1}:`,
                    error?.message || error
                );

                await msg.reply(
                    `⚠︎ 𝙽𝙾 𝙿𝚄𝙳𝙴 𝙳𝙴𝚂𝙲𝙰𝚁𝙶𝙰𝚁 𝙴𝙻 𝚅Í𝙳𝙴𝙾 ${i + 1}`
                );
            }
        }

        if (sent === 0) {
            await msg.reply(
                '⚠︎ 𝙽𝙾 𝙵𝚄𝙴 𝙿𝙾𝚂𝙸𝙱𝙻𝙴 𝙴𝙽𝚅𝙸𝙰𝚁 𝙻𝙾𝚂 𝚅Í𝙳𝙴𝙾𝚂'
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
            '⚠︎ 𝙾𝙲𝚄𝚁𝚁𝙸Ó 𝚄𝙽 𝙴𝚁𝚁𝙾𝚁 𝙰𝙻 𝙱𝚄𝚂𝙲𝙰𝚁 𝙴𝙽 𝚃𝙸𝙺𝚃𝙾𝙺'
        );
    } finally {
        processing.delete(requestKey);
    }
}
