import type { AxiosInstance, AxiosResponse } from 'axios';
import type { Readable } from 'node:stream';

type MediaFormat = 'mp3' | 'mp4';

const PREPARATION_TIMEOUT_MS = 185_000;
const TRANSFER_TIMEOUT_MS = 60_000;
const MAX_ERROR_BYTES = 4096;

export const MAX_YAE_MEDIA_BYTES = 40 * 1024 * 1024;
export const WHATSAPP_UPLOAD_TIMEOUT_MS = 75_000;

export class YaeMediaError extends Error {
    readonly code: string;
    readonly status?: number;
    readonly retrySeconds?: number;

    constructor(code: string, message: string, status?: number, retrySeconds?: number) {
        super(message);
        this.name = 'YaeMediaError';
        this.code = code;
        this.status = status;
        this.retrySeconds = retrySeconds;
    }
}

function retryDelay(value: unknown): number | undefined {
    if (typeof value !== 'string' && typeof value !== 'number') return;
    const text = String(value).trim();
    const seconds = /^\d+$/.test(text) ? Number(text) : Math.ceil((Date.parse(text) - Date.now()) / 1000);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds, 3600);
}

async function readApiCode(stream: Readable | undefined): Promise<string | undefined> {
    if (!stream?.[Symbol.asyncIterator]) return;
    const chunks: Buffer[] = [];
    let size = 0;
    try {
        for await (const value of stream) {
            const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
            size += chunk.length;
            if (size > MAX_ERROR_BYTES) return;
            chunks.push(chunk);
        }
        const code = JSON.parse(Buffer.concat(chunks, size).toString('utf8'))?.error;
        return typeof code === 'string' && /^[a-z0-9_]{1,60}$/i.test(code) ? code : undefined;
    } catch {
        return;
    }
}

async function apiError(response: AxiosResponse<Readable>): Promise<YaeMediaError> {
    const { status, headers, data } = response;
    const retry = retryDelay(headers?.['retry-after']);
    const wait = retry ? ` Espera ${retry} s antes de reintentar.` : ' Inténtalo más tarde.';
    let code: string | undefined;
    if (String(headers?.['content-type'] ?? '').startsWith('application/json')) {
        code = await readApiCode(data);
    }

    let message = `⚠️ La API no pudo entregar el archivo (HTTP ${status}).`;
    if (status === 429) message = '⏳ SaveTube alcanzó su límite temporal.' + wait;
    else if (status === 503) message = '⏳ La API está ocupada o iniciando.' + wait;
    else if (code === 'savetube_transfer_timeout' || code === 'savetube_transfer_idle') message = '⏳ SaveTube dejó de enviar datos antes de completar el archivo.';
    else if (code === 'savetube_encode_timeout') message = '⏳ La conversión del archivo tardó demasiado. Intenta con un video más corto.';
    else if (status === 504 || status === 408) message = '⏳ La API superó el tiempo de preparación. Intenta con un enlace más corto.';
    else if (status === 413) message = '⚠️ El archivo supera el límite de 40 MB.';
    else if (status === 422) message = '⚠️ SaveTube no pudo preparar ese video. Prueba otro enlace público.';
    else if (code === 'savetube_incomplete') message = '⚠️ SaveTube interrumpió la descarga antes de completarla.';
    else if (code === 'savetube_file_access' || code === 'savetube_access') message = '⚠️ SaveTube rechazó el acceso a ese archivo.';
    else if (code === 'savetube_file_unavailable') message = '⚠️ El archivo de SaveTube ya no está disponible.';

    return new YaeMediaError(code ?? `HTTP_${status}`, message, status, retry);
}

export async function withYaeDownload<T>(
    client: Pick<AxiosInstance, 'get'>,
    format: MediaFormat,
    videoId: string,
    consume: (response: AxiosResponse<Readable>, signal: AbortSignal) => Promise<T>
): Promise<T> {
    const controller = new AbortController();
    const transferError = new YaeMediaError('TRANSFER_TIMEOUT', '⏳ La API comenzó a enviar el archivo, pero la transferencia tardó demasiado.');
    const prepareError = new YaeMediaError('PREPARE_TIMEOUT', '⏳ La API no respondió a tiempo. Intenta con un enlace más corto.');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startTimer = (duration: number, error: YaeMediaError) => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(error), duration);
        timer.unref?.();
    };
    let response: AxiosResponse<Readable> | undefined;
    startTimer(PREPARATION_TIMEOUT_MS, prepareError);
    try {
        try {
            response = await client.get<Readable>(`https://yae-media-api.onrender.com/${format}`, {
                params: { url: `https://youtu.be/${videoId}` },
                responseType: 'stream',
                signal: controller.signal,
                maxRedirects: 0,
                headers: {
                    Accept: format === 'mp3' ? 'audio/mpeg' : 'video/mp4',
                    'Accept-Encoding': 'identity'
                }
            });
        } catch (error: any) {
            response = error?.response;
            if (!response) throw error;
        }

        startTimer(TRANSFER_TIMEOUT_MS, transferError);
        if (response.status !== 200) throw await apiError(response);
        return await consume(response, controller.signal);
    } catch (error: any) {
        controller.signal.throwIfAborted();
        if (error instanceof YaeMediaError) throw error;
        if (!response) {
            throw new YaeMediaError('API_CONNECTION', '⚠️ No pude conectar con la API de Yae. Inténtalo más tarde.');
        }
        if (['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'UND_ERR_SOCKET'].includes(error?.code)) {
            throw new YaeMediaError('TRANSFER_INTERRUPTED', '⚠️ La conexión con la API se cortó antes de recibir el archivo completo.');
        }
        throw error;
    } finally {
        clearTimeout(timer);
        response?.data?.destroy?.();
    }
}

export function describeYaeMediaError(error: unknown, sending: boolean, format: MediaFormat): string {
    if (sending) return '⚠️ El archivo se descargó, pero WhatsApp no confirmó el envío. Inténtalo de nuevo.';
    if (error instanceof YaeMediaError) return error.message;
    return `⚠️ No pude preparar un archivo ${format.toUpperCase()} válido.`;
}

export async function sendYaePreview(
    sock: any,
    message: any,
    quoted: any,
    caption: string,
    thumbnail: Promise<Buffer | null>,
    isFinished: () => boolean
): Promise<void> {
    try {
        const image = await thumbnail;
        if (isFinished()) return;
        if (image) {
            await sock.sendMessage(message.from, { image, caption }, { quoted, mediaUploadTimeoutMs: 8_000 });
            return;
        }
    } catch {}

    if (!isFinished()) {
        try { await message.reply(caption); } catch {}
    }
}
