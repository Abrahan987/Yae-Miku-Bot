import { isOwner, warn } from '../lib/perms.ts';
import { changeBanner } from '../lib/subbot_config.ts';

export const command = ['nuevofotobot', 'setfotobot', 'setbannerbot', 'setbotbanner'];
export const category = 'owner';
export const description = 'Cambia el banner del principal por una imagen o MP4 (solo owner).';
export const owner = true;
export const admin = false;
export const botAdmin = false;
export const needsGroupMetadata = false;

export default async function (sock: any, msg: any, extra: any, _db: any, rawMsg: any) {
    if (!isOwner(sock, msg, rawMsg)) return msg.reply(warn.owner());
    return changeBanner(msg, extra);
}
