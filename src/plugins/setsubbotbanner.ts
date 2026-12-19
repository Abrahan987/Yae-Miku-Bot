import { deco, isOwner, warn } from '../lib/perms.ts';
import { changeBanner, getBotPhone, isSubBotOwner } from '../lib/subbot_config.ts';

export const command = ['setbanner', 'setsubbotbanner'];
export const category = 'info';
export const description = 'Cambia el banner de esta conexión por una imagen o MP4.';
export const admin = false;
export const botAdmin = false;
export const needsGroupMetadata = false;

export default async function (sock: any, msg: any, extra: any, _db: any, rawMsg: any) {
    const phone = getBotPhone(sock);
    if (!phone) {
        if (sock.subbotPhone || extra.command === 'setsubbotbanner') {
            return msg.reply('🪷 Este comando solo funciona desde un subbot vinculado.');
        }
        if (!isOwner(sock, msg, rawMsg)) return msg.reply(warn.owner());
    } else if (!isSubBotOwner(sock, msg, rawMsg, phone)) {
        return msg.reply(deco('𝙰𝙲𝙲𝙴𝚂𝙾 𝙳𝙴𝙽𝙴𝙶𝙰𝙳𝙾', '🪷 Solo el propietario de este subbot puede cambiar su banner.'));
    }
    return changeBanner(msg, extra, phone);
}
