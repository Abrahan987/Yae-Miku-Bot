import { displayUserName } from '../lib/display-name.ts';
import { createMentions, resolveTarget } from '../lib/simple.ts';
import { db, getUser, updateUser, getWarnings } from '../lib/database.ts';
import { getPartner, getMarriageDate, toJid } from '../lib/marry.ts';

export const command = ['perfil', 'profile'];
export const category = 'economia';
export const description = 'Muestra el perfil económico del usuario.';
export const admin = false;
export const botAdmin = false;

export default async function (sock: any, msg: any, extra: any) {
    const chatId = msg.from || msg.chat || extra?.chat;

    try {
        const resolved = await resolveTarget(
            sock,
            msg,
            chatId,
            extra?.participants
        );

        const target = resolved.key || msg.sender;
        const number = target.split('@')[0];
        const user = getUser(target);

        const pushName = target === msg.sender
            ? (msg.pushName || '')
            : '';

        if (!user.name && pushName) {
            updateUser(target, {
                name: pushName,
                yen: user.yen,
                banned: user.banned
            });

            user.name = pushName;
        }

        const name = displayUserName(
            target,
            msg,
            sock,
            user.name
        );

        const yen = Number(user.yen || 0);

        const rankRow = db.prepare(
            'SELECT COUNT(*) + 1 AS pos FROM users WHERE yen > ?'
        ).get(yen) as any;

        const totalRow = db.prepare(
            'SELECT COUNT(*) AS total FROM users'
        ).get() as any;

        let messages = 0;
        let warns = 0;

        if (msg.isGroup) {
            const row = db.prepare(
                'SELECT message_count FROM message_stats WHERE groupJid = ? AND userJid = ?'
            ).get(chatId, target) as any;

            messages = row ? Number(row.message_count) : 0;
            warns = getWarnings(chatId, target);
        }

        const scope = createMentions(chatId, sock, msg);
        const mentioned = [target];

        const partner = getPartner(target);

        let relationship = '*Soltero/a*';
        let marriageInfo = '';

        if (partner) {
            const partnerJid = toJid(partner);
            mentioned.push(partnerJid);

            const since = getMarriageDate(target);

            const days = since
                ? Math.max(0, Math.floor((Date.now() - since) / 86400000))
                : 0;

            relationship = scope.tag(partnerJid);
            marriageInfo = `\n│ ꕤ Casados: *${days} días*`;
        }

        let pp: string | null = null;

        try {
            pp = await sock.profilePictureUrl(target, 'image');
        } catch {
            pp = null;
        }

        const title = '🍓͜ᩧ𑂳ᰍ  𝗬𝗔𝗘 • 𝗣𝗥𝗢𝗙𝗜𝗟𝗘';

        const caption =
            `╭─〔 𝗨𝗦𝗨𝗔𝗥𝗜𝗢 〕\n` +
            `│ ꕤ Nombre: *${name}*\n` +
            `│ ꕤ Usuario: ${scope.tag(target)}\n` +
            `│ ꕤ ${target.endsWith('@lid') ? 'ID' : 'Número'}: ${number}\n` +
            `╰─────────────\n\n` +

            `╭─〔 𝗘𝗖𝗢𝗡𝗢𝗠𝗜́𝗔 〕\n` +
            `│ ꕤ Dinero: *¥${yen.toLocaleString()}*\n` +
            `│ ꕤ Ranking: *#${rankRow?.pos ?? 1}*\n` +
            `│ ꕤ Usuarios: *${totalRow?.total ?? 1}*\n` +
            `╰─────────────\n\n` +

            `╭─〔 𝗥𝗘𝗟𝗔𝗖𝗜𝗢́𝗡 〕\n` +
            `│ ꕤ Pareja: ${relationship}` +
            marriageInfo + `\n` +
            `╰─────────────` +

            (msg.isGroup
                ? `\n\n╭─〔 𝗔𝗖𝗧𝗜𝗩𝗜𝗗𝗔𝗗 〕\n` +
                  `│ ꕤ Mensajes: *${messages.toLocaleString()}*\n` +
                  `│ ꕤ Advertencias: *${warns}/3*\n` +
                  `╰─────────────`
                : '');

        const mentions = scope.ids(mentioned);

        const configuredPrefix = (global as any).prefix;

        const prefix = Array.isArray(configuredPrefix)
            ? configuredPrefix[0] || '.'
            : typeof configuredPrefix === 'string'
                ? configuredPrefix
                : '.';

        const buttons = [
            {
                text: 'Mi saldo',
                id: `${prefix}balance`
            },
            {
                text: 'Ranking económico',
                id: `${prefix}economyboard`
            },
            {
                text: 'Mi actividad económica',
                id: `${prefix}einfo`
            }
        ];

        if (typeof sock.sendCard === 'function') {
            try {
                return await sock.sendCard(
                    chatId,
                    {
                        ...(pp ? { image: { url: pp } } : {}),
                        title,
                        text: caption,
                        footer: 'Yae-Baileys • ABRAHAN-M',
                        mentions,
                        buttons
                    },
                    { quoted: msg }
                );
            } catch (error) {
                console.error('[YAE CARD ERROR]:', error);
            }
        } else {
            console.warn('[YAE-BAILEYS] sendCard no disponible.');
        }

        const fallback = `${title}\n\n${caption}`;

        if (pp) {
            try {
                return await sock.sendMessage(
                    chatId,
                    {
                        image: { url: pp },
                        caption: fallback,
                        mentions
                    },
                    { quoted: msg }
                );
            } catch {}
        }

        return await sock.sendMessage(
            chatId,
            {
                text: fallback,
                mentions
            },
            { quoted: msg }
        );

    } catch (error: any) {
        console.error('[PERFIL ERROR]:', error);
        return msg.reply('⚠️ Ocurrió un error al obtener el perfil.');
    }
}
