import { getJoinFilter, setJoinFilter } from '../lib/join-requests.ts';
import { deco, warn } from '../lib/perms.ts';

export const command = ['autoaceptar'];
export const category = 'admin';
export const description = 'Acepta solicitudes nuevas y rechaza los prefijos configurados. Usa on u off.';
export const admin = true;

export default async function (_sock: any, msg: any, extra: any) {
    if (!msg.isGroup) return msg.reply(warn.group());
    if (!extra?.isAdmin) return msg.reply(warn.admin());

    const [mode = '', ...codes] = extra.args || [];
    const option = mode.toLowerCase();
    const cmd = `${(global as any).prefix?.[0] || '.'}autoaceptar`;
    const reply = (body: string) => msg.reply(deco('𝙰𝚄𝚃𝙾𝙰𝙲𝙴𝙿𝚃𝙰𝚁', body));

    if (option === 'off' && !codes.length) {
        setJoinFilter(msg.from, null);
        return reply('🪷 Modo automático *desactivado*.\n> Los administradores revisarán las solicitudes.');
    }
    if (option === 'on') {
        if (!extra.isBotAdmin) return msg.reply(warn.botAdmin());
        if (!setJoinFilter(msg.from, codes)) {
            return reply(`🪷 Indica hasta tres prefijos adicionales de 1 a 3 dígitos separados por espacios.\n> Se conserva la configuración anterior.`);
        }
    }

    const filter = getJoinFilter(msg.from);
    const status = filter
        ? `🪷 Modo automático *activado*.\n🍓 Rechazo automático para ${filter.map(p => '+' + p).join(', ')}.\n> Acepto las demás solicitudes nuevas. Si no puedo verificar el número, la solicitud queda pendiente.`
        : '🪷 Modo automático *desactivado*.';
    const help = option === 'on' ? '' : `\n\n> ${cmd} on\n> ${cmd} off\n> Con on se filtra +212. Puedes añadir hasta tres prefijos después de on, separados por espacios.`;
    const notice = filter && extra.groupMetadata?.joinApprovalMode === false
        ? '\n\n🍓 Activa la aprobación de nuevos participantes en los ajustes del grupo.' : '';
    return reply(status + help + notice);
}
