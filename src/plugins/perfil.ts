import { displayUserName } from '../lib/display-name.ts';
import { createMentions, resolveTarget } from '../lib/simple.ts';
import { db, getUserBalance, updateUser, getWarnings } from '../lib/database.ts';
import { getPartner, getMarriageDate, toJid } from '../lib/marry.ts';
import { sendYaeCard } from '../lib/yae-card.ts';

export const command = ['perfil', 'profile'];
export const category = 'economia';
export const description = 'Consulta tu perfil o el de alguien mencionado o citado.';
export const admin = false;
export const botAdmin = false;

export default async function (sock: any, msg: any, extra: any) {
    const chat = msg.from || msg.chat || extra?.chat;
    try {
        const resolved = await resolveTarget(sock, msg, chat, extra?.participants);
        const target = resolved.key || msg.sender;
        const user = getUserBalance(target);
        if (!user.name && target === msg.sender && msg.pushName) {
            updateUser(target, { name: msg.pushName });
        }
        const name = displayUserName(target, msg, sock, user.name);
        const scope = createMentions(chat, sock, msg, extra?.participants);
        const tag = scope.tag(target);
        const rank = db.prepare(`
            SELECT (SELECT COUNT(*) + 1 FROM users WHERE yen > (SELECT yen FROM users WHERE jid = ?)) AS pos,
                   (SELECT COUNT(*) FROM users) AS total
        `).get(user.jid);
        const partner = getPartner(target);
        const pair = partner && toJid(partner);
        const since = pair && getMarriageDate(target);
        const days = since ? Math.max(0, Math.floor((Date.now() - since) / 86400000)) : 0;
        const metrics: [string, string][] = [
            ['Economía', '¥' + BigInt(user.yen).toLocaleString('es-CO')],
            ['Ranking', `#${rank.pos} / ${rank.total}`],
            ['Relación', pair ? scope.tag(pair) : 'Soltero/a'],
            pair ? ['Casados', since ? `${days} día${days === 1 ? '' : 's'}` : 'Sin fecha']
                : ['Banco', '¥' + BigInt(user.bank).toLocaleString('es-CO')]
        ];
        if (msg.isGroup) {
            const row = db.prepare('SELECT message_count FROM message_stats WHERE groupJid = ? AND userJid = ?')
                .get(chat, target);
            metrics.push(['Mensajes del grupo', Number(row?.message_count || 0).toLocaleString('es-CO')],
                ['Advertencias', `${getWarnings(chat, target)}/3`]);
        }
        return await sendYaeCard(sock, msg, {
            title: 'Perfil de usuario', name, detail: tag, avatar: target, metrics,
            note: pair ? `${tag}  ♡  ${scope.tag(pair)}` : tag,
            mentions: scope.ids(pair ? [target, pair] : [target]),
            buttons: [['Mi saldo', 'balance'], ['Ranking económico', 'economyboard'], ['Mi actividad', 'einfo']]
        });
    } catch (error) {
        console.error('[PERFIL ERROR]', error);
        return msg.reply('⚠️ Ocurrió un error al obtener el perfil.');
    }
}
