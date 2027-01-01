import { authorizeOwnerCommand } from '../lib/perms.ts';
import { deco } from '../lib/perms.ts';
import { getMainSocket } from '../lib/botcontext.ts';

export const command = ['restart'];
export const category = 'owner';
export const description = 'Reinicia el bot principal (solo owner).';
export const owner = true;

export default async function (sock: any, msg: any, _extra: any, _db: any, rawMsg: any) {
    if (!await authorizeOwnerCommand(sock, msg, rawMsg)) return;
    const mainSocket = sock?.subbotPhone ? getMainSocket() : sock;
    if (typeof mainSocket?.end !== 'function') {
        return msg.reply(deco('𝙴𝚁𝚁𝙾𝚁', '🪷 No se pudo reiniciar la conexión principal.'));
    }
    await msg.reply(deco('𝚁𝙴𝙸𝙽𝙸𝙲𝙸𝙾', '🪷 Reiniciando la conexión principal; los sub-bots seguirán activos.'));
    await mainSocket.end(new Error('Reinicio solicitado por el owner'));
}
