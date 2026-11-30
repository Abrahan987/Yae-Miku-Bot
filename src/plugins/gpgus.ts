import { getGroupRestriction, removeGroupRestriction, setGroupRestriction } from '../lib/database.ts';
import { deco, isOwner, warn } from '../lib/perms.ts';

export const command = ['gpgus'];
export const category = 'owner';
export const description = 'Listar grupos y restringir o habilitar comandos por grupo (solo owner).';
export const owner = true;
export const admin = false;
export const botAdmin = false;

const HELP = `🪷 Ejemplos:
> .gpgus
> .gpgus 2h spam repetido
> .gpgus permanente motivo
> .gpgus 120363XXXXXXXXXX@g.us 1d motivo
> .gpgus https://chat.whatsapp.com/CODIGO permanente motivo
> .gpgus liberar
> .gpgus liberar 120363XXXXXXXXXX@g.us`;

function parseDuration(value: string): number | null {
    const match = value.match(/^([1-9]\d*)(m|h|d|w)$/i);
    if (!match) return null;
    const amount = Number(match[1]);
    const unitMs: Record<string, number> = {
        m: 60_000,
        h: 3_600_000,
        d: 86_400_000,
        w: 604_800_000
    };
    const duration = amount * unitMs[match[2].toLowerCase()];
    return Number.isSafeInteger(duration) && Date.now() + duration < 8.64e15 ? duration : null;
}

function isInviteLink(value: string): boolean {
    return /^https?:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+\/?$/i.test(value);
}

async function resolveGroupId(sock: any, value: string): Promise<string | null> {
    if (value.endsWith('@g.us')) return value;
    if (!isInviteLink(value)) return null;
    if (typeof sock.groupGetInviteInfo !== 'function') return null;
    const code = new URL(value).pathname.split('/').filter(Boolean).at(-1);
    if (!code) return null;
    const info = await sock.groupGetInviteInfo(code);
    return typeof info?.id === 'string' && info.id.endsWith('@g.us') ? info.id : null;
}

function formatTime(untilTime: number): string {
    if (!untilTime) return 'permanente';
    const remaining = Math.max(0, untilTime - Date.now());
    const parts: string[] = [];
    let left = remaining;
    for (const [unit, ms] of [['d', 86_400_000], ['h', 3_600_000], ['m', 60_000]] as const) {
        const amount = Math.floor(left / ms);
        if (amount) {
            parts.push(`${amount}${unit}`);
            left -= amount * ms;
            if (parts.length === 2) break;
        }
    }
    return parts.join(' ') || 'menos de 1m';
}

async function listGroups(sock: any, msg: any): Promise<void> {
    if (typeof sock.groupFetchAllParticipating !== 'function') {
        await msg.reply(deco('𝙶𝚁𝚄𝙿𝙾𝚂', 'No puedo consultar la lista de grupos en esta conexión.'));
        return;
    }

    const groups = await sock.groupFetchAllParticipating();
    const entries = Object.entries(groups || {})
        .filter(([jid]) => jid.endsWith('@g.us'))
        .sort(([jidA], [jidB]) => jidA.localeCompare(jidB));
    if (!entries.length) {
        await msg.reply(deco('𝙶𝚁𝚄𝙿𝙾𝚂', 'No encontré grupos en esta conexión.'));
        return;
    }

    const lines: string[] = [];
    for (const [jid, metadata] of entries) {
        let link = 'No disponible';
        try {
            const code = await sock.groupInviteCode(jid);
            if (code) link = `https://chat.whatsapp.com/${code}`;
        } catch (error) {
            console.warn('[GPGUS INVITE LINK]:', jid, error);
        }
        const restriction = getGroupRestriction(jid);
        const name = String((metadata as any)?.subject || 'Grupo').replace(/[\r\n]/g, ' ').slice(0, 100);
        const status = restriction
            ? `Restringido (${formatTime(Number(restriction.until_time))})`
            : 'Activo';
        lines.push(`• ${name}\n  ID: ${jid}\n  Enlace: ${link}\n  Estado: ${status}`);
    }

    const output = `Grupos de esta conexión: ${entries.length}\n\n${lines.join('\n\n')}`;
    for (let i = 0; i < output.length; i += 2500) {
        await msg.reply(deco('𝙶𝚁𝚄𝙿𝙾𝚂 𝙳𝙴 𝚈𝙰𝙴', output.slice(i, i + 2500)));
    }
}

export default async function (sock: any, msg: any, extra: any, _db: any, rawMsg: any) {
    if (!isOwner(sock, msg, rawMsg)) {
        return msg.reply(warn.owner());
    }

    const input = String(extra?.rawArgs || '').trim();
    if (!input || input.toLowerCase() === 'lista') return listGroups(sock, msg);

    const args = input.split(/\s+/);
    const action = args[0].toLowerCase();
    const releasing = ['liberar', 'quitar', 'off'].includes(action);
    if (releasing) args.shift();

    let target: string | null = msg.isGroup ? msg.from : null;
    if (args[0] && (args[0].endsWith('@g.us') || isInviteLink(args[0]))) {
        target = await resolveGroupId(sock, args.shift()!);
    }
    if (!target || !target.endsWith('@g.us')) {
        return msg.reply(deco('𝙶𝙿𝙶𝚄𝚂', `No pude identificar el grupo. Usa el comando dentro del grupo o indica su ID/enlace.\n\n${HELP}`));
    }
    if (target !== msg.from) {
        if (typeof sock.groupFetchAllParticipating !== 'function') {
            return msg.reply(deco('𝙶𝙿𝙶𝚄𝚂', 'No puedo verificar los grupos de esta conexión ahora.'));
        }
        const groups = await sock.groupFetchAllParticipating();
        if (!groups?.[target]) {
            return msg.reply(deco('𝙶𝙿𝙶𝚄𝚂', 'Este bot no pertenece al grupo indicado. Usa .gpgus para ver sus grupos.'));
        }
    }

    if (releasing) {
        if (removeGroupRestriction(target)) {
            return msg.reply(deco('𝙶𝚁𝚄𝙿𝙾 𝙷𝙰𝙱𝙸𝙻𝙸𝚃𝙰𝙳𝙾', `Yae vuelve a responder comandos en:\n> ${target}`));
        }
        return msg.reply(deco('𝙶𝚁𝚄𝙿𝙾 𝙷𝙰𝙱𝙸𝙻𝙸𝚃𝙰𝙳𝙾', 'Ese grupo no tenía una restricción activa.'));
    }

    const durationToken = args.shift() || '';
    const permanent = ['permanente', 'permanent', 'perm'].includes(durationToken.toLowerCase());
    const durationMs = permanent ? 0 : parseDuration(durationToken);
    if (!permanent && durationMs === null) {
        return msg.reply(deco('𝙶𝙿𝙶𝚄𝚂', `Indica un tiempo (ej. 30m, 2h, 1d, 1w) o *permanente*.\n\n${HELP}`));
    }

    const reason = args.join(' ').trim().slice(0, 500) || 'No especificada';
    const restrictedBy = String(msg.sender || rawMsg?.key?.participant || rawMsg?.key?.remoteJid || 'owner');
    const untilTime = permanent ? 0 : Date.now() + durationMs!;
    setGroupRestriction(target, reason, restrictedBy, untilTime);
    const timeLabel = permanent ? 'permanente' : `durante ${durationToken}`;
    return msg.reply(deco(
        '𝙶𝚁𝚄𝙿𝙾 𝚁𝙴𝚂𝚃𝚁𝙸𝙽𝙶𝙸𝙳𝙾',
        `Yae dejó de responder comandos en:\n> ${target}\n\nRazón: ${reason}\nTiempo: ${timeLabel}\n\nPara habilitarlo: .gpgus liberar ${target}`
    ));
}
