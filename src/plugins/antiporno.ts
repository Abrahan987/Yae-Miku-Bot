import { isAntipornoEnabled, setAntiporno } from '../lib/antiporno.ts';
import { deco, warn } from '../lib/perms.ts';

export const command = ['antiporno'];
export const category = 'admin';
export const description = 'Detecta y elimina contenido explícito en el grupo. Usa on u off.';
export const admin = true;

export default async function (_sock: any, msg: any, extra: any) {
    if (!msg.isGroup) return msg.reply(warn.group());
    if (!extra?.isAdmin) return msg.reply(warn.admin());
    const reply = (body: string) => msg.reply(deco('𝙰𝙽𝚃𝙸𝙿𝙾𝚁𝙽𝙾', body));
    const mode = (extra.args || []).join(' ').toLowerCase();
    const info = '🍓 Las imágenes, stickers, GIF y videos de miembros se envían a Stellar para su análisis. Se excluyen los archivos de una sola vista.';
    if (mode === 'on') {
        if (!extra.isBotAdmin) return msg.reply(warn.botAdmin());
        if (!global.key) return reply('🪷 Falta configurar la clave de Stellar.');
        setAntiporno(msg.from, true);
        return reply(`🪷 Filtro *activado* en este grupo.\n\n${info}\n> Eliminaré el contenido explícito detectado y avisaré al usuario sin expulsarlo.`);
    }
    if (mode === 'off') {
        setAntiporno(msg.from, false);
        return reply('🪷 Filtro *desactivado* en este grupo.');
    }
    const cmd = `${(global as any).prefix?.[0] || '.'}antiporno`;
    return reply(`🪷 Filtro *${isAntipornoEnabled(msg.from) ? 'activado' : 'desactivado'}*.\n\n${info}\n\n> ${cmd} on\n> ${cmd} off`);
}
