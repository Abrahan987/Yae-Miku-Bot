import { createMentions } from '../lib/simple.ts';
import axios from 'axios';

const BASE_URL = 'https://api.stellarwa.xyz/sfw/interaction';

const API_TIMEOUT = 20000;
const MAX_MEDIA_SIZE = 15 * 1024 * 1024;

const symbols = [
    '(⁠◠⁠‿⁠◕⁠)',
    '˃͈◡˂͈',
    '૮(˶ᵔᵕᵔ˶)ა',
    '(づ｡◕‿◕｡)づ',
    '(✿◡‿◡)',
    '(꒪⌓꒪)',
    '(✿✪‿✪｡)',
    '(*≧ω≦)',
    '(✧ω◕)'
];

function getRandomSymbol() {
    return symbols[Math.floor(Math.random() * symbols.length)];
}

const captions: Record<string, (from: string, to: string) => string> = {
    kiss: (from, to) => from === to ? 'se manda un beso al aire.' : 'le da un beso a',
    hug: (from, to) => from === to ? 'se abraza a sí mismo.' : 'abraza a',
    pat: (from, to) => from === to ? 'se acaricia la cabeza.' : 'acaricia la cabeza de',
    slap: (from, to) => from === to ? 'se dio una bofetada a sí mismo.' : 'le dio una bofetada a',
    cuddle: (from, to) => from === to ? 'se acurruca solo.' : 'se acurruca con',
    tickle: (from, to) => from === to ? 'se hace cosquillas a sí mismo.' : 'le hace cosquillas a',
    punch: (from, to) => from === to ? 'se dio un puñetazo a sí mismo.' : 'le dio un puñetazo a',
    bite: (from, to) => from === to ? 'se mordió a sí mismo.' : 'muerde a',
    dance: (from, to) => from === to ? 'está bailando solo.' : 'baila con',
    angry: (from, to) => from === to ? 'está muy enojado.' : 'está enojado con',
    bored: (from, to) => from === to ? 'está muy aburrido.' : 'está aburrido de',
    cry: (from, to) => from === to ? 'está llorando.' : 'está llorando por',
    happy: (from, to) => from === to ? 'está muy feliz.' : 'está feliz con',
    sad: (from, to) => from === to ? 'está triste.' : 'está triste por',
    scared: (from, to) => from === to ? 'tiene miedo.' : 'tiene miedo de',
    smile: (from, to) => from === to ? 'está sonriendo.' : 'le sonrió a',
    wink: (from, to) => from === to ? 'le guiñó un ojo al espejo.' : 'le guiñó un ojo a',
    blush: (from, to) => from === to ? 'se sonrojó.' : 'se sonrojó por',
    laugh: (from, to) => from === to ? 'se está riendo.' : 'se está burlando de',
    think: (from, to) => from === to ? 'está pensando.' : 'no puede dejar de pensar en',
    walk: (from, to) => from === to ? 'salió a caminar en soledad.' : 'decidió dar un paseo con',
    run: (from, to) => from === to ? 'está corriendo por su vida.' : 'está corriendo con',
    eat: (from, to) => from === to ? 'está comiendo algo delicioso.' : 'está comiendo con',
    sleep: (from, to) => from === to ? 'está durmiendo plácidamente.' : 'está durmiendo con',
    pout: (from, to) => from === to ? 'está haciendo pucheros.' : 'le está haciendo pucheros a',
    highfive: (from, to) => from === to ? 'se chocó los cinco con el espejo.' : 'chocó los cinco con',
    handhold: (from, to) => from === to ? 'se toma la mano a sí mismo.' : 'le toma la mano a',
    wave: (from, to) => from === to ? 'se saludó a sí mismo en el espejo.' : 'está saludando a',
    clap: (from, to) => from === to ? 'está aplaudiendo por algo.' : 'está aplaudiendo a',
    cringe: (from, to) => from === to ? 'siente cringe.' : 'siente cringe por',
    bonk: (from, to) => from === to ? 'se dio un bonk a sí mismo.' : 'le dio un bonk a',
    lick: (from, to) => from === to ? 'se lamió por curiosidad.' : 'lamió a',
    kill: (from, to) => from === to ? 'se autoeliminó en modo dramático.' : 'asesinó a',
};

const descriptions: Record<string, string> = {
    kiss: 'Dale un beso a alguien.',
    hug: 'Abraza a alguien.',
    pat: 'Acaricia la cabeza de alguien.',
    slap: 'Dale una bofetada a alguien.',
    cuddle: 'Acurrúcate con alguien.',
    tickle: 'Hazle cosquillas a alguien.',
    punch: 'Dale un puñetazo a alguien.',
    bite: 'Muerde a alguien.',
    dance: 'Baila con alguien.',
    angry: 'Muestra tu enojo.',
    bored: 'Muestra tu aburrimiento.',
    cry: 'Llora por alguien.',
    happy: 'Muestra tu felicidad.',
    sad: 'Muestra tu tristeza.',
    scared: 'Muestra tu miedo.',
    smile: 'Sonríele a alguien.',
    wink: 'Guíñale un ojo a alguien.',
    blush: 'Sonrójate.',
    laugh: 'Ríete de alguien.',
    think: 'Piensa en alguien.',
    walk: 'Pasea con alguien.',
    run: 'Corre con alguien.',
    eat: 'Come con alguien.',
    sleep: 'Duerme con alguien.',
    pout: 'Haz pucheros.',
    highfive: 'Choca los cinco con alguien.',
    handhold: 'Toma la mano de alguien.',
    wave: 'Saluda a alguien.',
    clap: 'Aplaude a alguien.',
    cringe: 'Siente cringe por alguien.',
    bonk: 'Dale un bonk a alguien.',
    lick: 'Lame a alguien.',
    kill: 'Asesina a alguien (broma).',
};

const commandAliases: Record<string, string> = {
    muak: 'kiss',
    beso: 'kiss',
    abrazo: 'hug',
    caricia: 'pat',
    acurruca: 'cuddle',
    cosquillas: 'tickle',
    puñetazo: 'punch',
    morder: 'bite',
    bailar: 'dance',
    aburrido: 'bored',
    feliz: 'happy',
    triste: 'sad',
    correr: 'run',
    comer: 'eat',
    nom: 'eat',
};

export const command = [
    ...Object.keys(captions),
    ...Object.keys(commandAliases),
];

export const menu = Object.keys(captions).map(action => ({
    command: [
        action,
        ...Object.entries(commandAliases)
            .filter(([, target]) => target === action)
            .map(([alias]) => alias),
    ],
    description: descriptions[action] || 'Realiza una acción anime.',
}));

export const category = 'diversión';
export const description = 'Realiza una acción/interacción anime.';
export const admin = false;
export const botAdmin = false;

function getPerformanceStatus(ms: number): string {
    if (ms < 1000) return 'EXCELENTE';
    if (ms < 3000) return 'RÁPIDA';
    if (ms < 5000) return 'REGULAR';

    return 'LENTA';
}

async function downloadInteraction(action: string): Promise<Buffer> {
    const start = performance.now();
    const key = String(global.key || '').trim();
    if (!key) {
        throw Object.assign(new Error('Falta global.key'), { code: 'MISSING_STELLAR_KEY' });
    }
    const signal = AbortSignal.timeout(API_TIMEOUT);

    const response = await axios.get(BASE_URL, {
        params: {
            inter: action,
            key
        },
        responseType: 'arraybuffer',
        timeout: API_TIMEOUT,
        signal,
        maxContentLength: MAX_MEDIA_SIZE
    });

    let contentType = String(
        response.headers?.['content-type'] || ''
    ).toLowerCase();

    let buffer: Buffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data);

    if (contentType.includes('application/json')) {
        const json = JSON.parse(buffer.toString('utf-8'));

        const fileUrl =
            json?.url ||
            json?.result?.url ||
            json?.result;

        if (
            typeof fileUrl !== 'string' ||
            !fileUrl.startsWith('https://')
        ) {
            throw new Error('Stellar no devolvió un archivo válido.');
        }

        const file = await axios.get(fileUrl, {
            responseType: 'arraybuffer',
            timeout: API_TIMEOUT,
            signal,
            maxContentLength: MAX_MEDIA_SIZE
        });

        contentType = String(
            file.headers?.['content-type'] || ''
        ).toLowerCase();

        buffer = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
    }

    if (!buffer.length) {
        throw new Error('Stellar devolvió un archivo vacío.');
    }

    if (buffer.length > MAX_MEDIA_SIZE) {
        throw new Error('El archivo supera el límite de 15 MB.');
    }

    const validFormat =
        contentType.startsWith('video/') ||
        contentType.includes('image/gif') ||
        contentType.includes('application/octet-stream');

    const prefix = buffer.subarray(0, 64).toString('utf8').trimStart();
    if (!validFormat || /^[<{\[]/.test(prefix)) {
        throw new Error('Stellar devolvió un formato incompatible.');
    }

    const elapsed = performance.now() - start;

    console.log(
        `[INTER] ${action.toUpperCase()} | ` +
        `HTTP ${response.status} | ` +
        `${(elapsed / 1000).toFixed(2)}s | ` +
        `${(buffer.length / 1024).toFixed(2)} KB | ` +
        getPerformanceStatus(elapsed)
    );

    return buffer;
}

export default async function (
    sock: any,
    msg: any,
    extra: any
) {
    const commandUsed = String(
        extra.command || ''
    ).toLowerCase();

    const currentCommand =
        commandAliases[commandUsed] || commandUsed;

    if (!Object.hasOwn(captions, currentCommand)) return;

    const chatId = msg.chat || msg.from;

    const tags = createMentions(
        chatId,
        sock,
        msg,
        extra?.participants
    );

    const sender = msg.sender;
    const senderName = tags.tag(sender);

    const start = performance.now();

    try {
        const mentions = msg.mentionedJid || [];

        let targetJid = mentions[0];

        if (!targetJid && msg.quoted) {
            targetJid = msg.quoted.sender;
        }

        const targetName = targetJid
            ? tags.tag(targetJid)
            : senderName;

        const descripcion = captions[currentCommand](
            senderName,
            targetName
        );

        const buffer = await downloadInteraction(
            currentCommand
        );

        const symbol = getRandomSymbol();

        const caption = targetJid && senderName !== targetName
            ? `${symbol} *${senderName}* ${descripcion} *${targetName}*`
            : `${symbol} *${senderName}* ${descripcion}`;

        return await sock.sendMessage(
            chatId,
            {
                video: buffer,
                gifPlayback: true,
                caption,
                mentions: tags.ids(
                    targetJid
                        ? [targetJid, sender]
                        : [sender]
                )
            },
            { quoted: msg }
        );

    } catch (error: any) {
        const elapsed = (
            (performance.now() - start) / 1000
        ).toFixed(2);

        const status = error?.response?.status;

        const timeout =
            error?.code === 'ECONNABORTED' ||
            error?.code === 'ETIMEDOUT' ||
            error?.code === 'ERR_CANCELED' ||
            error?.name === 'TimeoutError' ||
            error?.name === 'AbortError';

        const reason = timeout
            ? 'TIMEOUT'
            : status
                ? `HTTP ${status}`
                : error?.code || error?.name || 'ERROR';

        console.error(
            `[INTER ERROR] ${currentCommand.toUpperCase()} | ` +
            `${reason} | ${elapsed}s`
        );

        if (timeout) {
            return msg.reply(
                '⚠️ La API está tardando demasiado en responder. Intenta de nuevo en unos momentos.'
            );
        }

        if (status === 429) {
            return msg.reply(
                '⚠️ La API está saturada. Intenta nuevamente en unos momentos.'
            );
        }

        if (status >= 500) {
            return msg.reply(
                '⚠️ Stellar presenta problemas en sus servidores. Intenta más tarde.'
            );
        }

        return msg.reply(
            '⚠️ Error al traer la acción. Intenta de nuevo en unos momentos.'
        );
    }
}