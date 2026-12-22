import { withGacha, getCatalog, getGlobalHarem, cd, cdLeft, fmtTime } from '../lib/gacha.ts';

export const command = ['gachainfo', 'ginfo', 'infogacha'];
export const category = 'gacha';
export const description = 'Ver tu información de gacha.';

const timeText = (ms: number) => (ms <= 0 ? 'Ahora' : fmtTime(ms));

export default withGacha(async ({ sock, displayName, chatId, userJid, reply }) => {
    const { all, series } = getCatalog();
    const { rows, count } = await getGlobalHarem(sock, userJid);
    const totalValue = rows.reduce((sum, row) => sum + row.value * row.copies, 0);

    return reply(
        'GACHA',
        `Usuario: *${displayName(userJid)}*\n\nⴵ RollWaifu » *${timeText(cdLeft(userJid, cd.roll(chatId)))}*\nⴵ Claim » *${timeText(cdLeft(userJid, cd.claim(chatId)))}*\nⴵ Vote » *${timeText(cdLeft(userJid, cd.vote))}*\nⴵ Robwaifu » *${timeText(cdLeft(userJid, cd.rob(chatId)))}*\n\n♡ Personajes reclamados » *${count}*\n✰ Valor total » *${totalValue.toLocaleString()}*\n❏ Personajes totales » *${all.length}*\n❏ Series totales » *${series.length}*`
    );
});
