import { withGacha, getCatalog, claimRoll, getRoll, getClaimMessage, cd, cdLeft, fmtTime } from '../lib/gacha.ts';

export const command = ['claim', 'c', 'reclamar'];
export const category = 'gacha';
export const needsGroupMetadata = false;
export const description = 'Reclamar un personaje.';

const CLAIM_COOLDOWN = 30 * 60 * 1000;

export default withGacha(async ({ displayName, msg, chatId, userJid, extra, reply, send }) => {
    const left = cdLeft(userJid, cd.claim(chatId));
    if (left > 0) return reply('CLAIM', `Debes esperar *${fmtTime(left)}* para usar *${extra.command}* de nuevo.`);

    const quotedId = msg.quoted?.key?.id;
    const roll = quotedId ? getRoll(chatId, quotedId) : undefined;
    if (!roll) return reply('CLAIM', 'Debes citar un personaje válido para reclamar.');

    const char = getCatalog().byId.get(roll.charId);
    if (!char) return reply('CLAIM', 'Personaje no encontrado en characters.json.');

    const now = Date.now();

    const result = claimRoll(chatId, quotedId, userJid, CLAIM_COOLDOWN);
    if (result.status === 'missing') return reply('CLAIM', 'Debes citar un personaje válido para reclamar.');
    if (result.status === 'cooldown') return reply('CLAIM', `Debes esperar *${fmtTime(result.left)}* para usar *${extra.command}* de nuevo.`);
    if (result.status === 'claimed') {
        return reply('CLAIM', `El personaje *${char.name}* ya ha sido reclamado por *${displayName(result.owner)}*.`);
    }
    if (result.status === 'reserved') {
        const seconds = ((roll.reservedUntil - now) / 1000).toFixed(1);
        return reply('CLAIM', `Este personaje está protegido por *${displayName(roll.rollerJid)}* durante *${seconds}s*.`);
    }
    if (result.status === 'expired') {
        const seconds = ((now - roll.expiresAt) / 1000).toFixed(1);
        return reply('CLAIM', `El personaje ha expirado » ${seconds}s.`);
    }

    const name = displayName(userJid);
    const custom = getClaimMessage(userJid);
    const text = custom
        ? custom.replace(/€user/g, `*${name}*`).replace(/€character/g, `*${char.name}*`)
        : `*${char.name}* ha sido reclamado por *${name}*`;

    const seconds = ((now - roll.createdAt) / 1000).toFixed(1);
    return send(`❀ ${text} (${seconds}s)`);
});
