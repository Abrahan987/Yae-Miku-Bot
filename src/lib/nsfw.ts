import axios from 'axios';
import { isIP } from 'node:net';
import { fileTypeFromBuffer } from 'file-type';
import { getSetting } from './database.ts';

const MAX_MEDIA_SIZE = 80 * 1024 * 1024;

function findMediaUrl(value: unknown): string | undefined {
    if (typeof value === 'string') {
        return /^https?:\/\//i.test(value.trim()) ? value.trim() : undefined;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            const result = findMediaUrl(item);
            if (result) return result;
        }
        return undefined;
    }

    if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        const orderedValues = [
            record.url,
            record.image,
            record.video,
            record.media,
            record.link,
            record.result,
            record.data,
            ...Object.values(record)
        ];

        for (const item of orderedValues) {
            const result = findMediaUrl(item);
            if (result) return result;
        }
    }

    return undefined;
}

function validateMediaUrl(value: string): string {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local') ||
        isIP(hostname) !== 0
    ) {
        throw new Error('La API devolvió una URL de contenido no válida.');
    }
    return url.toString();
}

function isJson(contentType: string, buffer: Buffer): boolean {
    return contentType.includes('application/json') ||
        /^[\s]*[\[{]/.test(buffer.subarray(0, 64).toString('utf8'));
}

async function getResponse(url: string) {
    return axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 60000,
        maxContentLength: MAX_MEDIA_SIZE,
        maxBodyLength: MAX_MEDIA_SIZE,
        maxRedirects: 0,
        headers: {
            Accept: 'application/json,image/*,video/*',
            'User-Agent': 'Mozilla/5.0'
        }
    });
}

async function getMedia(endpoint: string): Promise<{ buffer: Buffer; mime: string }> {
    let response = await getResponse(endpoint);
    let buffer = Buffer.from(response.data);
    let mime = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();

    if (isJson(mime, buffer) || mime.startsWith('text/plain')) {
        let payload: unknown;
        try {
            payload = JSON.parse(buffer.toString('utf8'));
        } catch {
            const text = buffer.toString('utf8').trim();
            payload = text;
        }
        const mediaUrl = findMediaUrl(payload);
        if (!mediaUrl) throw new Error('La API no devolvió un enlace de imagen o video.');

        response = await getResponse(validateMediaUrl(mediaUrl));
        buffer = Buffer.from(response.data);
        mime = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    }

    if (!buffer.length) throw new Error('La API devolvió un archivo vacío.');

    const fileType = await fileTypeFromBuffer(buffer);
    mime = fileType?.mime || mime;
    if (!mime.startsWith('image/') && !mime.startsWith('video/')) {
        throw new Error('La API no devolvió una imagen o video compatible.');
    }

    return { buffer, mime };
}

export async function sendNsfwMedia(
    sock: any,
    msg: any,
    endpoint: string,
    caption: string
): Promise<void> {
    if (!msg.isGroup) {
        await msg.reply('🔞 Estos comandos solo están disponibles en grupos con NSFW activado.');
        return;
    }

    if (getSetting(`antiporno:${msg.from}`) === '1') {
        await msg.reply('🪷 Los comandos NSFW están bloqueados mientras *antiporno* esté activo.');
        return;
    }

    if (getSetting(`nsfw:${msg.from}`) !== '1') {
        await msg.reply('🔞 Los comandos NSFW están desactivados en este grupo. Un administrador puede activarlos con *.nsfw on*.');
        return;
    }

    const { buffer, mime } = await getMedia(endpoint);
    if (getSetting(`antiporno:${msg.from}`) === '1') return;
    await sock.sendMessage(
        msg.from,
        mime.startsWith('video/')
            ? { video: buffer, mimetype: mime, caption }
            : { image: buffer, mimetype: mime, caption },
        { quoted: msg }
    );
}
