import {
    startSubBot,
    listActiveBots,
    normalizePhone
} from '../lib/subbot.ts';

export const command = ['qr', 'code'];
export const category = 'socket';
export const description = 'Vincula un sub-bot mediante QR o código.';
export const admin = false;
export const botAdmin = false;

const ESPERA_MS = 80000;
const MAX_SUBS = 60;

const tiempos = new Map<string, number>();

function formatearTiempo(ms: number): string {
    const s = Math.ceil(ms / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;

    return m > 0
        ? `${m}m ${r}s`
        : `${r}s`;
}

export default async function (
    sock: any,
    msg: any,
    extra: any
) {
    if (
        msg.isGroup ||
        !/@(s\.whatsapp\.net|lid)$/.test(msg.from || '')
    ) {
        return msg.reply(
            `🪷 *𝗦𝗨𝗕-𝗕𝗢𝗧 • 𝗩𝗜𝗡𝗖𝗨𝗟𝗔𝗖𝗜𝗢́𝗡*\n` +
            `─────── ❀ ───────\n\n` +
            `🍓 Por seguridad, ejecuta este comando en el chat privado del bot.`
        );
    }

    const sender: string = msg.sender;
    const esCode = extra.command === 'code';

    let solicitudRegistrada = false;

    try {
        const argsTexto: string =
            Array.isArray(extra.args)
                ? extra.args.join('')
                : String(extra.args || '');

        const digitosManual =
            argsTexto.replace(/\D/g, '');

        const tieneManual =
            digitosManual.length > 0;

        if (
            tieneManual &&
            (
                digitosManual.length < 8 ||
                digitosManual.length > 15
            )
        ) {
            return msg.reply(
                `⚠️ El número no es válido.\n\n` +
                `🪷 Ejemplo: *.code +595981123456*`
            );
        }

        const ahora = Date.now();
        const ultimo = tiempos.get(sender) || 0;

        if (ahora - ultimo < ESPERA_MS) {
            return msg.reply(
                `🪷 *𝗦𝗨𝗕-𝗕𝗢𝗧 • 𝗘𝗦𝗣𝗘𝗥𝗔*\n` +
                `─────── ❀ ───────\n\n` +
                `🍓 Debes esperar *${formatearTiempo(
                    ESPERA_MS - (ahora - ultimo)
                )}* antes de intentarlo nuevamente.`
            );
        }

        if (listActiveBots().length >= MAX_SUBS) {
            return msg.reply(
                `🪷 *𝗦𝗨𝗕-𝗕𝗢𝗧 • 𝗟𝗜́𝗠𝗜𝗧𝗘*\n` +
                `─────── ❀ ───────\n\n` +
                `🍓 No hay espacios disponibles para nuevos SubBots.`
            );
        }

        let numero: string | null = null;

        if (tieneManual) {
            numero = normalizePhone(digitosManual);

        } else if (
            sender &&
            sender.endsWith('@s.whatsapp.net')
        ) {
            numero = normalizePhone(
                sender.split('@')[0].split(':')[0]
            );
        }

        if (!numero) {
            return msg.reply(
                `🪷 *𝗦𝗨𝗕-𝗕𝗢𝗧 • 𝗡𝗨́𝗠𝗘𝗥𝗢*\n` +
                `─────── ❀ ───────\n\n` +
                `🍓 No pude identificar tu número de WhatsApp.\n\n` +
                `> Escribe tu propio número con el código de país.\n\n` +
                `ꨄ︎ *.${esCode ? 'code' : 'qr'} +595981123456*`
            );
        }

        tiempos.set(sender, ahora);
        solicitudRegistrada = true;

        const timer = setTimeout(() => {
            if (tiempos.get(sender) === ahora) {
                tiempos.delete(sender);
            }
        }, ESPERA_MS);

        timer.unref?.();

        await msg.reply(
            `🪷 *𝗦𝗨𝗕-𝗕𝗢𝗧 • 𝗩𝗜𝗡𝗖𝗨𝗟𝗔𝗖𝗜𝗢́𝗡*\n` +
            `─────── ❀ ───────\n\n` +
            `🍓 Generando tu ${esCode
                ? 'código de vinculación'
                : 'código QR'
            }...\n\n` +
            `ꨄ︎ Powered by Yae-Baileys`
        );

        await startSubBot({
            phone: numero,
            isCode: esCode,
            mainSocket: sock,
            mainChat: msg.from,
            mainMsg: msg
        });

    } catch (error: any) {
        if (solicitudRegistrada) {
            tiempos.delete(sender);
        }

        if (
            !String(error?.message || '')
                .includes('Ya tienes un sub-bot activo')
        ) {
            console.error(
                '[SUBBOT ERROR]',
                error
            );
        }

        return msg.reply(
            `⚠️ ${error?.message || 'Error al vincular el sub-bot.'}`
        );
    }
}
