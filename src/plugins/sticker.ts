import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { randomUUID } from 'node:crypto';
import {
    downloadContentFromMessage,
    generateWAMessageContent,
    prepareWAMessageMedia,
    proto
} from '@whiskeysockets/baileys';
import { fileTypeFromBuffer } from 'file-type';
import webp from 'node-webpmux';

export const command = ['sticker', 's', 'stiker', 'brat', 'bratv', 'bratvideo', 'bratanime', 'stickeraudio', 'sa', 'audiosticker'];
export const category = 'stickers';
export const description = 'Convierte imágenes, videos y texto en stickers, incluidos stickers con audio.';
export const menu = [
    { command: ['sticker', 's', 'stiker'], description: 'Convierte una imagen o video en sticker.' },
    { command: ['brat'], description: 'Crea un sticker brat con texto.' },
    { command: ['bratv', 'bratvideo'], description: 'Crea un sticker brat animado con texto.' },
    { command: ['bratanime'], description: 'Crea un sticker brat anime con texto.' },
    { command: ['stickeraudio', 'sa', 'audiosticker'], description: 'Crea un sticker animado con el audio de un video.' }
];
export const admin = false;
export const botAdmin = false;

const processTmpDir = path.join(os.tmpdir(), `yae-miku-stickers-${process.pid}`);
const legacyTmpDir = path.join(os.tmpdir(), 'yae-miku-stickers');

function isProcessAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error: any) {
        return error?.code === 'EPERM';
    }
}

for (const name of fs.readdirSync(os.tmpdir())) {
    const match = name.match(/^yae-miku-stickers-(\d+)$/);
    if (!match || Number(match[1]) === process.pid || isProcessAlive(Number(match[1]))) continue;
    try {
        fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
    } catch (error) {
        console.warn('[STICKER TEMP CLEANUP]:', error);
    }
}

fs.mkdirSync(processTmpDir, { recursive: true });

if (fs.existsSync(legacyTmpDir)) {
    const staleBefore = Date.now() - 60 * 60 * 1000;
    const ownedFile = /^(?:in-|out-|audio-in-|audio-sticker-|audio-track-|frame-|normalized-)[\w.-]+$/;
    for (const name of fs.readdirSync(legacyTmpDir)) {
        if (!ownedFile.test(name)) continue;
        const file = path.join(legacyTmpDir, name);
        try {
            if (fs.statSync(file).isFile() && fs.statSync(file).mtimeMs < staleBefore) {
                fs.unlinkSync(file);
            }
        } catch (error) {
            console.warn('[STICKER TEMP CLEANUP]:', file, error);
        }
    }
}

const stickerProcess = process as NodeJS.Process & { yaeStickerCleanupInstalled?: boolean };
if (!stickerProcess.yaeStickerCleanupInstalled) {
    stickerProcess.yaeStickerCleanupInstalled = true;
    process.once('exit', () => {
        try {
            fs.rmSync(processTmpDir, { recursive: true, force: true });
        } catch (error) {
            console.warn('[STICKER TEMP CLEANUP]:', error);
        }
    });
}

const shapeArgs: Record<string, string> = {
    '-c': 'circle',
    '-d': 'diamond',
    '-b': 'border',
    '-f': 'frame',
    '-m': 'mirror',
    '-x': 'cover'
};

const effectArgs: Record<string, string> = {
    '-blur': 'blur',
    '-sepia': 'sepia',
    '-sharpen': 'sharpen',
    '-brighten': 'brighten',
    '-darken': 'darken',
    '-invert': 'invert',
    '-grayscale': 'grayscale',
    '-flip': 'flip',
    '-flop': 'flop',
    '-rotate90': 'rotate90'
};

const isUrl = (text: string) => /^https?:\/\/\S+$/i.test(text);
const MAX_STICKER_BYTES = 900 * 1024;
const MAX_INPUT_BYTES = 20 * 1024 * 1024;

function installAudioStickerSupport(): void {
    const Message = proto.Message as any;
    if (Message.__yaeAudioStickerInstalled) return;

    const StickerMessage = Message.StickerMessage;
    const AudioMessage = Message.AudioMessage;
    const originalStickerEncode = StickerMessage.encode;
    const originalMessageEncode = Message.encode;

    StickerMessage.encode = function (message: any, writer: any) {
        writer = originalStickerEncode(message, writer);

        if (message.premium != null) writer.uint32(192).int32(message.premium);
        if (message.emojis != null) writer.uint32(202).string(message.emojis);
        if (message.audioMessage) {
            AudioMessage.encode(message.audioMessage, writer.uint32(210).fork()).ldelim();
        }

        return writer;
    };

    Message.encode = function (message: any, writer: any) {
        if (!message?.stickerMessage?.audioMessage) {
            return originalMessageEncode(message, writer);
        }

        const { stickerMessage, ...outer } = message;
        writer = originalMessageEncode(outer, writer);
        const container = writer.uint32(1074).fork();
        const futureProof = container.uint32(10).fork();
        originalMessageEncode({ stickerMessage }, futureProof).ldelim();
        return container.ldelim();
    };

    Message.__yaeAudioStickerInstalled = true;
}

installAudioStickerSupport();

function helpText(prefix: string) {
    return (
        `🪷 *𝗦𝗧𝗜𝗖𝗞𝗘𝗥*\n` +
        `─────── ❀ ───────\n\n` +
        `🍓 *Uso:*\n` +
        `> ${prefix}s (responde o envía una imagen/video)\n` +
        `> ${prefix}s <url de imagen/video>\n` +
        `> ${prefix}s Pack • Autor\n\n` +
        `✦ *Formas:*\n` +
        `> -c círculo\n` +
        `> -d diamante\n` +
        `> -b borde\n` +
        `> -f marco\n` +
        `> -m espejo\n` +
        `> -x rellenar (cover)\n\n` +
        `✦ *Efectos:*\n` +
        `> -blur -sepia -sharpen -brighten\n` +
        `> -darken -invert -grayscale\n` +
        `> -flip -flop -rotate90\n\n` +
        `─────── ❀ ───────`
    );
}

function buildFilters(shape: string | undefined, effects: string[], size: number): string {
    const W = size;
    const H = size;
    const f: string[] = [];

    if (shape === 'cover') {
        f.push(`scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`);
    } else {
        f.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease`);
        f.push(`pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`);
    }

    f.push('format=rgba');

    for (const e of effects) {
        switch (e) {
            case 'blur': f.push('gblur=sigma=5'); break;
            case 'sepia': f.push('colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131'); break;
            case 'sharpen': f.push('unsharp=5:5:1.0:5:5:0.0'); break;
            case 'brighten': f.push('eq=brightness=0.05'); break;
            case 'darken': f.push('eq=brightness=-0.05'); break;
            case 'invert': f.push('negate'); break;
            case 'grayscale': f.push('hue=s=0'); break;
            case 'flip': f.push('hflip'); break;
            case 'flop': f.push('vflip'); break;
            case 'rotate90': f.push('transpose=1'); break;
        }
    }

    if (shape === 'mirror') f.push('hflip');

    if (shape === 'circle') {
        const c = W / 2;
        f.push(`geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte((X-${c})*(X-${c})+(Y-${c})*(Y-${c}),${c * c}),alpha(X,Y),0)'`);
    }
    if (shape === 'diamond') {
        const c = W / 2;
        f.push(`geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(abs(X-${c})+abs(Y-${c}),${c}),alpha(X,Y),0)'`);
    }
    if (shape === 'border') f.push(`drawbox=x=0:y=0:w=${W}:h=${H}:color=white@0.9:t=10`);
    if (shape === 'frame') f.push(`drawbox=x=15:y=15:w=${W - 30}:h=${H - 30}:color=white@0.7:t=8`);

    f.push('format=yuva420p');
    return f.join(',');
}

function runFFmpegArgs(args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        p.stderr.on('data', (d) => (err = (err + d.toString()).slice(-1500)));
        p.on('error', reject);
        p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err || `ffmpeg code ${code}`))));
    });
}

async function encodeWebp(input: string, output: string, filters: (size: number) => string, animated: boolean, fast = false): Promise<Buffer> {
    const settings: { size: number; fps?: number; quality: number }[] = animated
        ? (fast
        ? [
            { size: 384, fps: 10, quality: 45 },
            { size: 320, fps: 8, quality: 35 },
            { size: 256, fps: 6, quality: 25 },
            { size: 192, fps: 5, quality: 20 },
            { size: 128, fps: 5, quality: 15 }
        ]
        : [
            { size: 512, fps: 15, quality: 60 },
            { size: 512, fps: 12, quality: 50 },
            { size: 448, fps: 12, quality: 50 },
            { size: 448, fps: 10, quality: 40 },
            { size: 384, fps: 10, quality: 40 },
            { size: 384, fps: 8, quality: 30 },
            { size: 320, fps: 8, quality: 30 },
            { size: 256, fps: 6, quality: 25 },
            { size: 192, fps: 5, quality: 20 },
            { size: 128, fps: 5, quality: 15 }
        ])
        : [
            { size: 512, quality: 80 },
            { size: 512, quality: 70 },
            { size: 448, quality: 60 },
            { size: 384, quality: 50 },
            { size: 320, quality: 40 },
            { size: 256, quality: 30 },
            { size: 192, quality: 20 },
            { size: 128, quality: 15 }
        ];

    for (const setting of settings) {
        const args = [
            '-y', '-i', input, '-map', '0:v:0',
            ...(animated ? ['-t', '10'] : ['-frames:v', '1']),
            '-vf', `${animated ? `fps=${setting.fps},` : ''}${filters(setting.size)}`,
            '-an', '-c:v', 'libwebp',
            ...(animated ? ['-loop', '0', '-preset', 'default'] : []),
            '-q:v', String(setting.quality), '-compression_level', '6', output
        ];
        await runFFmpegArgs(args);
        const result = fs.readFileSync(output);
        if (result.length <= MAX_STICKER_BYTES) return result;
    }

    throw new Error('El sticker supera 900 KB incluso después de comprimirlo.');
}

async function addExif(buffer: Buffer, packname: string, author: string, emoji = '🪷'): Promise<Buffer> {
    const img = new (webp as any).Image();
    await img.load(buffer);

    const json = {
        'sticker-pack-id': `yae-miku-${Date.now()}`,
        'sticker-pack-name': packname,
        'sticker-pack-publisher': author,
        emojis: [emoji]
    };

    const exifAttr = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8');
    const exif = Buffer.concat([exifAttr, jsonBuff]);
    exif.writeUIntLE(jsonBuff.length, 14, 4);

    img.exif = exif;
    return await img.save(null);
}

async function collectMedia(stream: AsyncIterable<Uint8Array>): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
        total += chunk.length;
        if (total > MAX_INPUT_BYTES) {
            throw new Error('El archivo supera el límite de 20 MB.');
        }
        chunks.push(Buffer.from(chunk));
    }
    if (!total) throw new Error('El archivo multimedia está vacío.');
    return Buffer.concat(chunks, total);
}

async function downloadQuoted(media: any, type: string, quoted?: any): Promise<Buffer> {
    let buffer: Buffer;
    if (quoted?.type === `${type}Message` && typeof quoted.download === 'function') {
        try {
            const downloaded = await quoted.download();
            if (downloaded?.length) {
                if (downloaded.length > MAX_INPUT_BYTES) {
                    throw new Error('El archivo supera el límite de 20 MB.');
                }
                buffer = downloaded;
            } else {
                throw new Error('No se pudo recuperar el archivo citado.');
            }
        } catch (error: any) {
            if (error?.message?.includes('límite de 20 MB')) throw error;
            if (!media?.mediaKey || !(media?.directPath || media?.url)) throw error;
            const stream = await downloadContentFromMessage(media, type as any);
            buffer = await collectMedia(stream);
        }
    } else {
        const stream = await downloadContentFromMessage(media, type as any);
        buffer = await collectMedia(stream);
    }
    if (type !== 'sticker' || !buffer.length) return buffer;

    const image = new (webp as any).Image();
    await image.load(buffer);
    return image.save(null, { exif: false, iccp: false, xmp: false });
}

async function normalizeAnimatedWebp(buffer: Buffer, stamp: string, files: string[]): Promise<string> {
    const image = new (webp as any).Image();
    await image.load(buffer);
    if (!image.hasAnim || !Array.isArray(image.frames) || !image.frames.length) {
        throw new Error('No pude leer los cuadros del sticker animado.');
    }

    const frameCount = Math.min(image.frames.length, 150);
    const frameBuffers: Buffer[] = await image.demux({
        buffers: true,
        start: 0,
        end: frameCount - 1
    });
    const sequence = path.join(processTmpDir, `frame-${stamp}-%06d.webp`);
    for (let i = 0; i < frameBuffers.length; i++) {
        const framePath = path.join(processTmpDir, `frame-${stamp}-${String(i).padStart(6, '0')}.webp`);
        files.push(framePath);
        fs.writeFileSync(framePath, frameBuffers[i]);
    }

    const delays = image.frames.slice(0, frameBuffers.length)
        .map((frame: any) => Number(frame.delay) || 100);
    const averageDelay = delays.reduce((sum: number, delay: number) => sum + delay, 0) / delays.length;
    const fps = Math.max(5, Math.min(30, Math.round(1000 / averageDelay)));
    const gifPath = path.join(processTmpDir, `normalized-${stamp}.gif`);
    files.push(gifPath);
    await runFFmpegArgs([
        '-y', '-framerate', String(fps), '-i', sequence, '-t', '10',
        '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba',
        '-loop', '0', gifPath
    ]);
    return gifPath;
}

async function makeAudioSticker(sock: any, msg: any, files: string[], packname: string, author: string): Promise<void> {
    const video = msg.quoted?.type === 'videoMessage'
        ? msg.quoted
        : msg.type === 'videoMessage'
            ? msg
            : null;
    if (!video) {
        await msg.reply(
            `🍓 Responde a un video con sonido y escribe *${(global as any).prefix?.[0] || '.'}stickeraudio*, o envía un video con ese comando como descripción.`
        );
        return;
    }

    if (Number(video.msg?.seconds || 0) > 60) {
        await msg.reply('⚠️ El video debe durar 60 segundos o menos; el sticker usará los primeros 10.');
        return;
    }

    const source = await video.download();
    if (!source?.length) {
        await msg.reply('⚠️ No puedo acceder al archivo del video. Reenvíalo al grupo o envíalo directamente con el comando como descripción y vuelve a intentar.');
        return;
    }
    if (source.length > 20 * 1024 * 1024) throw new Error('El video supera el límite de 20 MB.');

    const stamp = randomUUID();
    const inputPath = path.join(processTmpDir, `audio-in-${stamp}.mp4`);
    const stickerPath = path.join(processTmpDir, `audio-sticker-${stamp}.webp`);
    const audioPath = path.join(processTmpDir, `audio-track-${stamp}.ogg`);
    files.push(inputPath, stickerPath, audioPath);
    fs.writeFileSync(inputPath, source);

    const conversions = await Promise.allSettled([
        encodeWebp(inputPath, stickerPath, (size) =>
            `scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=yuva420p`,
        true,
        true),
        runFFmpegArgs([
            '-y', '-i', inputPath, '-map', '0:a:0', '-t', '10', '-vn',
            '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '48k', '-f', 'ogg', audioPath
        ]).catch((error: Error) => {
            throw new Error(`No pude extraer el audio; verifica que el video tenga sonido. ${error.message}`);
        })
    ]);
    const failedConversion = conversions.find((result) => result.status === 'rejected');
    if (failedConversion?.status === 'rejected') throw failedConversion.reason;

    const audioBuffer = fs.readFileSync(audioPath);
    if (!audioBuffer.length) {
        throw new Error('El video no contiene una pista de audio y video compatible.');
    }
    const rawWebpBuffer = fs.readFileSync(stickerPath);
    const webpBuffer = await addExif(rawWebpBuffer, packname, author, '🔊');

    const upload = { upload: sock.waUploadToServer };
    const [stickerContent, audioContent] = await Promise.all([
        generateWAMessageContent({ sticker: webpBuffer }, upload),
        prepareWAMessageMedia({
            audio: audioBuffer,
            mimetype: 'audio/ogg; codecs=opus',
            ptt: true
        }, upload)
    ]);
    const stickerMessage = stickerContent.stickerMessage as any;
    const audioMessage = audioContent.audioMessage as any;
    if (!stickerMessage || !audioMessage) {
        throw new Error('Baileys no pudo preparar los archivos multimedia.');
    }

    delete audioMessage.ptt;
    stickerMessage.isAnimated = true;
    stickerMessage.premium = 0;
    stickerMessage.emojis = '🔊';
    stickerMessage.audioMessage = audioMessage;
    const videoKey = video.key || {};
    stickerMessage.contextInfo = {
        stanzaId: videoKey.id,
        participant: videoKey.participant || video.sender || msg.sender,
        remoteJid: videoKey.remoteJid || msg.from || msg.chat
    };
    await sock.relayMessage(msg.chat || msg.from, { stickerMessage }, {});
}

async function downloadBrat(text: string, endpoint: string): Promise<{ buffer: Buffer; ext: string; animated: boolean }> {
    const url = new URL(`https://api.delirius.online/canvas/${endpoint}`);
    url.searchParams.set('text', text);
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`La API respondió con HTTP ${response.status}`);
    if (!response.body) throw new Error('La API no devolvió contenido');
    const limit = 10 * 1024 * 1024;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > limit) throw new Error('La respuesta de la API supera 10 MB');
        chunks.push(Buffer.from(chunk));
    }
    const buffer = Buffer.concat(chunks);
    const type = await fileTypeFromBuffer(buffer);
    const allowed = endpoint === 'bratvideo'
        ? ['video/mp4', 'video/webm', 'image/gif', 'image/webp']
        : ['image/png', 'image/jpeg', 'image/webp'];
    if (!type || !allowed.includes(type.mime)) throw new Error('La API no devolvió un formato multimedia compatible');
    return { buffer, ext: type.ext, animated: endpoint === 'bratvideo' };
}

async function makeSticker(buffer: Buffer, ext: string, animated: boolean, shape: string | undefined, effects: string[], packname: string, author: string, files: string[]): Promise<Buffer> {
    const stamp = randomUUID();
    const inputPath = path.join(processTmpDir, `in-${stamp}.${ext}`);
    const outputPath = path.join(processTmpDir, `out-${stamp}.webp`);
    files.push(inputPath, outputPath);
    fs.writeFileSync(inputPath, buffer);
    const conversionInput = ext === 'webp' && animated
        ? await normalizeAnimatedWebp(buffer, stamp, files)
        : inputPath;
    const sticker = await encodeWebp(conversionInput, outputPath, (size) => buildFilters(shape, effects, size), animated);
    return addExif(sticker, packname, author);
}

export default async function (sock: any, msg: any, extra: any) {
    const args: string[] = extra.args || [];
    const prefix = (global as any).prefix?.[0] || '.';
    const files: string[] = [];

    try {
        const nameBot = (global as any).namebot || 'Yae Miku Bot';
        const creador = (global as any).nmcreador || '';
        const userName = msg.pushName || 'Usuario';

        const bratCommand = String(extra.command || '').toLowerCase();
        if (['stickeraudio', 'sa', 'audiosticker'].includes(bratCommand)) {
            await makeAudioSticker(sock, msg, files, nameBot, `Creador: ${creador}\nUsuario: ${userName}`);
            return;
        }

        if (['brat', 'bratv', 'bratvideo', 'bratanime'].includes(bratCommand)) {
            const text = (typeof extra.rawArgs === 'string' ? extra.rawArgs : args.join(' ')).trim();
            if (!text) {
                return msg.reply(`🪷 *BRAT*\n\n🍓 Escribe el texto para tu sticker.\n> ${prefix}${bratCommand} Hola Yae`);
            }
            const endpoint = bratCommand === 'bratv' ? 'bratvideo' : bratCommand;
            const media = await downloadBrat(text, endpoint);
            const sticker = await makeSticker(media.buffer, media.ext, media.animated, undefined, [], nameBot, `Creador: ${creador}\nUsuario: ${userName}`, files);
            await sock.sendMessage(msg.chat || msg.from, { sticker }, { quoted: msg });
            return;
        }

        if (args[0] === '-list' || args[0] === 'help') {
            return msg.reply(helpText(prefix));
        }

        let urlArg: string | null = null;
        const rest: string[] = [];
        for (const a of args) {
            if (isUrl(a)) urlArg = a;
            else rest.push(a);
        }

        const shapes = rest.filter((a) => shapeArgs[a.toLowerCase()]).map((a) => shapeArgs[a.toLowerCase()]);
        const effects = rest.filter((a) => effectArgs[a.toLowerCase()]).map((a) => effectArgs[a.toLowerCase()]);
        const shape = shapes[0];

        const customText = rest.filter((a) => !a.startsWith('-')).join(' ').trim();
        const parts = customText.split(/[•|]/).map((p) => p.trim()).filter(Boolean);

        const packname = parts[0] || `${nameBot}`;
        const author = parts[1] || `Creador: ${creador}\nUsuario: ${userName}`;

        let media: any = null;
        let mediaType = '';
        let mime = '';

        const current = msg.message || {};
        const candidates: Array<{ type: string; content: any }> = [];

        const pushCandidate = (m: any) => {
            if (!m) return;
            for (const t of ['imageMessage', 'videoMessage', 'stickerMessage']) {
                if (m[t]) candidates.push({ type: t, content: m[t] });
            }
        };

        pushCandidate(current);
        pushCandidate(current.viewOnceMessage?.message);
        pushCandidate(current.viewOnceMessageV2?.message);
        if (msg.quoted?.msg && msg.quoted?.type) {
            candidates.push({ type: msg.quoted.type, content: msg.quoted.msg });
        }

        const found = candidates.find((c) => ['imageMessage', 'videoMessage', 'stickerMessage'].includes(c.type));
        if (found) {
            media = found.content;
            mediaType = found.type.replace('Message', '');
            mime = media.mimetype || '';
        }

        let inputBuffer: Buffer | null = null;
        let isAnimated = false;
        let ext = 'img';

        if (media) {
            if (mediaType === 'video' && (media.seconds || 0) > 15) {
                return msg.reply('⚠️ El video no puede durar más de 15 segundos.');
            }
            inputBuffer = await downloadQuoted(media, mediaType, msg.quoted);
            isAnimated = mediaType === 'video' || /gif/i.test(mime) || (mediaType === 'sticker' && !!media.isAnimated);
            ext = mediaType === 'video' ? 'mp4' : mediaType === 'sticker' ? 'webp' : /png/i.test(mime) ? 'png' : 'jpg';
        } else if (urlArg) {
            if (!/\.(jpe?g|png|gif|webp|mp4|mov|webm|mkv)(\?.*)?$/i.test(urlArg)) {
                return msg.reply('⚠️ La URL debe ser de una imagen (jpg, png, gif, webp) o video (mp4, mov, webm, mkv).');
            }
            const res = await fetch(urlArg, { signal: AbortSignal.timeout(60000) });
            if (!res.ok) return msg.reply('⚠️ No pude descargar ese archivo desde la URL.');
            if (Number(res.headers.get('content-length') || 0) > MAX_INPUT_BYTES) {
                return msg.reply('⚠️ El archivo supera el límite de 20 MB.');
            }
            inputBuffer = await collectMedia(res.body!);
            const m = urlArg.match(/\.(jpe?g|png|gif|webp|mp4|mov|webm|mkv)(\?.*)?$/i);
            ext = (m?.[1] || 'img').toLowerCase();
            isAnimated = /^(gif|mp4|mov|webm|mkv)$/.test(ext);
        }

        if (!inputBuffer) {
            return msg.reply(
                `🪷 *𝗦𝗧𝗜𝗖𝗞𝗘𝗥*\n\n` +
                `🍓 Envía o responde a una imagen, video, gif o sticker.\n` +
                `📌 También puedes usar una URL.\n\n` +
                `> Usa *${prefix}s -list* para ver formas y efectos`
            );
        }

        const finalBuffer = await makeSticker(inputBuffer, ext, isAnimated, shape, effects, packname, author, files);

        await sock.sendMessage(msg.chat, { sticker: finalBuffer }, { quoted: msg });
    } catch (error: any) {
        console.error('[STICKER ERROR]:', error);
        if (error?.code === 'ENOSPC') {
            return msg.reply('⚠️ No hay suficiente espacio temporal para crear el sticker. Elimina archivos temporales del servidor o libera almacenamiento e inténtalo de nuevo.');
        }
        const brat = ['brat', 'bratv', 'bratvideo', 'bratanime'].includes(String(extra.command || '').toLowerCase());
        return msg.reply(
            `⚠️ *ERROR AL CREAR STICKER*\n\n` +
            `🍥 ${error?.message?.slice(0, 200) || 'Error desconocido'}\n\n` +
            (brat ? '📌 Comprueba la API de Delirius y que ffmpeg esté instalado.' : '📌 Verifica que ffmpeg esté instalado.')
        );
    } finally {
        for (const f of files) {
            try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
        }
    }
}
