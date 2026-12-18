import { decodeJid, UserJid } from '#simple';
import { getSubBotConfig } from './database.ts';

const norm = (x: any): string => String(x || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const strip = (n: string): string => (n.startsWith('521') ? '52' + n.slice(3) : n);

export function isMainBot(sock: any): boolean {
    return !sock?.subbotPhone;
}

export function isOwner(sock: any, msg: any, rawMsg?: any): boolean {
    const owners = ([] as any[])
        .concat((global as any).owner || [])
        .map(norm)
        .filter(Boolean)
        .flatMap((n) => [n, strip(n)]);

    const key = rawMsg?.key || msg?.key || {};
    if (key.fromMe && isMainBot(sock)) return true;
    if (key.fromMe) {
        return [sock?.user?.id, sock?.subbotPhone]
            .filter((id) => typeof id === 'string' && (id.endsWith('@s.whatsapp.net') || /^\d+$/.test(id)))
            .map(norm)
            .flatMap((n) => [n, strip(n)])
            .some((n) => !!n && owners.includes(n));
    }

    const group = key.remoteJid?.endsWith('@g.us') ?? msg?.isGroup;
    const ids = (group
        ? [key.participant || rawMsg?.participant, key.participantPn, key.participantAlt]
        : [key.remoteJid, key.remoteJidAlt])
        .map(decodeJid).filter(Boolean);
    // Never treat a LID's digits, a mention, or a quoted participant as a phone number.
    const direct = ids.filter(id => /^\d+@s\.whatsapp\.net$/.test(id));
    const phones = direct.length ? direct : ids
        .filter(id => /^\d+@lid$/.test(id))
        .map(id => UserJid(sock, msg?.from, id))
        .filter(id => /^\d+@s\.whatsapp\.net$/.test(id));
    return phones.length > 0 && phones.every(id => owners.includes(strip(norm(id))));
}

/** Mensaje con la decoracion de Yae */
export function deco(title: string, body: string): string {
    return `${(global as any).namebot}\n\n🍓͜ᩧ𑂳ᰍ  ${title}\n\n${body}\n\nꨄ︎ ${(global as any).nmcreador}`;
}

export const warn = {
    owner: () =>
        deco('𝙰𝙲𝙲𝙴𝚂𝙾 𝙳𝙴𝙽𝙴𝙶𝙰𝙳𝙾', '🪷 Este comando solo puede ser usado por el *owner* del bot.'),
    admin: () =>
        deco('𝙰𝙲𝙲𝙴𝚂𝙾 𝙳𝙴𝙽𝙴𝙶𝙰𝙳𝙾', '🪷 Este comando solo puede ser usado por los *administradores* del grupo.'),
    botAdmin: () =>
        deco('𝙰𝙲𝙲𝙴𝚂𝙾 𝙳𝙴𝙽𝙴𝙶𝙰𝙳𝙾', '🪷 El bot necesita ser *administrador* del grupo para ejecutar este comando.'),
    group: () =>
        deco('𝚂𝙾𝙻𝙾 𝙶𝚁𝚄𝙿𝙾𝚂', '🪷 Este comando solo puede usarse dentro de un *grupo*.'),
};

export async function authorizeOwnerCommand(sock: any, msg: any, rawMsg: any): Promise<boolean> {
    if (isOwner(sock, msg, rawMsg)) return true;
    await msg.reply(warn.owner());
    return false;
}

export function commandInput(extra: any): string {
    if (typeof extra?.rawArgs === 'string') return extra.rawArgs.trim();
    if (typeof extra?.text === 'string') {
        const match = extra.text.trim().match(/^\S+[ \t\r\n]+([\s\S]*)$/);
        if (match) return match[1].trim();
    }
    return Array.isArray(extra?.args) ? extra.args.join(' ').trim() : '';
}

export async function replyOwnerOutput(msg: any, title: string, value: string): Promise<void> {
    const output = value || '(sin salida)';
    const maximum = 12000;
    const shortened = output.length > maximum
        ? `${output.slice(0, maximum)}\n\n[Salida truncada]`
        : output;
    for (let i = 0; i < shortened.length; i += 3000) {
        await msg.reply(deco(title, shortened.slice(i, i + 3000)));
    }
}

function senderIds(sock: any, msg: any, rawMsg: any): string[] {
    const key = rawMsg?.key || {};
    const ids = msg.isGroup
        ? [key.participant, key.participantPn, key.participantAlt]
        : [key.remoteJid, key.remoteJidAlt];
    return [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id)
        .flatMap(id => [decodeJid(id), UserJid(sock, msg.from, id)])
        .filter(Boolean))];
}

function numberOf(jid: string): string {
    return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

function phoneVariants(number: string): string[] {
    const digits = numberOf(number);
    if (!digits) return [];
    return [digits, digits.startsWith('521') ? `52${digits.slice(3)}` : digits];
}

export function isMainPrivateModeOwner(sock: any, msg: any, rawMsg: any): boolean {
    if (sock?.subbotPhone) return false;
    if (rawMsg?.key?.fromMe) return true;
    const owners = ([] as any[]).concat((global as any).owner || [])
        .flatMap(value => phoneVariants(String(value)));
    return senderIds(sock, msg, rawMsg)
        .filter(id => id.endsWith('@s.whatsapp.net'))
        .some(id => phoneVariants(id).some(number => owners.includes(number)));
}

export function isSubbotPrivateModeOwner(sock: any, msg: any, rawMsg: any, phone: string): boolean {
    if (rawMsg?.key?.fromMe || isOwner(sock, msg, rawMsg)) return true;
    const config = getSubBotConfig(phone);
    if (!config) return false;
    const storedOwner = numberOf(String(config.owner_jid || ''));
    const resolvedOwner = storedOwner ? UserJid(sock, msg.from, `${storedOwner}@lid`) : '';
    const ownerPhones = resolvedOwner.endsWith('@s.whatsapp.net') ? phoneVariants(resolvedOwner) : [];
    const phoneNumbers = phoneVariants(phone);
    const ownLid = decodeJid(sock?.user?.lid || '');
    return senderIds(sock, msg, rawMsg).some(id => {
        if (id === ownLid && !!ownLid) return true;
        const number = numberOf(id);
        if (!number) return false;
        if (storedOwner && number === storedOwner &&
            (id.endsWith('@s.whatsapp.net') || resolvedOwner.endsWith('@s.whatsapp.net'))) return true;
        return id.endsWith('@s.whatsapp.net') &&
            phoneVariants(id).some(value => phoneNumbers.includes(value) || ownerPhones.includes(value));
    });
}
