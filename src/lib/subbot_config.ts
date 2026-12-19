import { existsSync } from 'node:fs';
import { fileTypeFromBuffer } from 'file-type';
import { UserJid } from '#simple';
import { deco, isOwner } from './perms.ts';
import { db, getSetting, setSetting, deleteSetting, getSubBotConfig as getSubBotConfigDB, setSubBotConfig as setSubBotConfigDB, updateSubBotName as updateSubBotNameDB, updateSubBotBanner as updateSubBotBannerDB } from './database.ts';

const normalizePhone = (input: string): string => {
    let s = String(input).replace(/\D/g, '');
    if (!s) return '';
    if (s.startsWith('0')) s = s.replace(/^0+/, '');
    if (s.length === 10 && s.startsWith('3')) s = '57' + s;
    if (s.startsWith('52') && !s.startsWith('521') && s.length >= 12) s = '521' + s.slice(2);
    if (s.startsWith('54') && !s.startsWith('549') && s.length >= 11) s = '549' + s.slice(2);
    return s;
};

const cleanJid = (jid: string = ''): string => {
    return jid.replace(/:\d+/, '').split('@')[0];
};

export function initializeSubBotConfig(phone: string, ownerJid: string) {
    const normalizedPhone = normalizePhone(phone);
    const ownerNumber = cleanJid(ownerJid) || normalizedPhone;

    try {
        const existing = getSubBotConfigDB(normalizedPhone);
        if (existing) {
            return existing;
        }

        return setSubBotConfigDB(normalizedPhone, {
            owner_jid: ownerNumber
        });
    } catch (error) {
        console.error('[SUBBOT_CONFIG_INIT]', normalizedPhone, error);
        return null;
    }
}

export function getSubBotName(phone: string): string | null {
    try {
        const normalized = normalizePhone(phone);
        const config = getSubBotConfigDB(normalized);
        return config?.name || null;
    } catch (error) {
        console.error('[SUBBOT_CONFIG_GET_NAME]', phone, error);
        return null;
    }
}

export function getSubBotBanner(phone: string): string | null {
    try {
        const normalized = normalizePhone(phone);
        const config = getSubBotConfigDB(normalized);
        return config?.banner || null;
    } catch (error) {
        console.error('[SUBBOT_CONFIG_GET_BANNER]', phone, error);
        return null;
    }
}

const digits = (x: any): string => String(x || '').split('@')[0].split(':')[0].replace(/\D/g, '');

export function canModifySubBot(phone: string, userJid: string): boolean {
    try {
        const normalized = normalizePhone(phone);
        const config = getSubBotConfigDB(normalized);
        if (!config) return false;
        const userNumber = digits(userJid);
        if (!userNumber) return false;
        let ownerResolved = '';
        try { ownerResolved = digits(UserJid(null, '', `${digits(config.owner_jid)}@lid`)); } catch {}
        return userNumber === digits(config.owner_jid) || userNumber === normalized || (!!ownerResolved && userNumber === ownerResolved);
    } catch (error) {
        console.error('[SUBBOT_CONFIG_CAN_MODIFY]', phone, error);
        return false;
    }
}

export function isSubBotOwner(sock: any, msg: any, rawMsg: any, phone: string): boolean {
    try {
        if (rawMsg?.key?.fromMe) return true;
        if (isOwner(sock, msg, rawMsg)) return true;

        const sender = String(msg?.sender || rawMsg?.key?.participant || rawMsg?.key?.remoteJid || '');
        let resolved = sender;
        try {
            resolved = UserJid(sock, msg?.from, sender) || sender;
        } catch {}

        const key = rawMsg?.key || {};
        const candidates = [sender, resolved, key.participant, key.participantPn, key.participantAlt, key.remoteJidAlt]
            .map(digits)
            .filter(Boolean);
        const own = [sock?.user?.id, sock?.user?.lid].map(digits).filter(Boolean);
        if (candidates.some((n) => own.includes(n))) return true;

        return candidates.some((n) => canModifySubBot(phone, n));
    } catch (error) {
        console.error('[SUBBOT_CONFIG_IS_OWNER]', phone, error);
        return false;
    }
}

export function setSubBotName(phone: string, name: string) {
    try {
        const normalized = normalizePhone(phone);
        const trimmed = name.trim();
        if (!trimmed) throw new Error('El nombre no puede estar vacío');
        if (trimmed.length > 100) throw new Error('El nombre es muy largo (máx. 100 caracteres)');
        return updateSubBotNameDB(normalized, trimmed);
    } catch (error) {
        console.error('[SUBBOT_CONFIG_SET_NAME]', phone, error);
        throw error;
    }
}

export function getSubBotConfiguration(phone: string) {
    try {
        const normalized = normalizePhone(phone);
        return getSubBotConfigDB(normalized);
    } catch (error) {
        console.error('[SUBBOT_CONFIG_GET]', phone, error);
        return null;
    }
}


export function getBotPhone(sock: any): string {
    return sock?.subbotPhone ? normalizePhone(sock.subbotPhone) : '';
}

export function resolveBotName(sock: any, fallback: string): string {
    const phone = getBotPhone(sock);
    if (!phone) return fallback;
    return getSubBotName(phone) || fallback;
}

type BannerType = 'image' | 'video';
type Banner = { image: Buffer | { url: string } } | { video: Buffer | { url: string }; gifPlayback: true };
const mainBannerKey = 'menu:banner:main';
const mediaKey = (phone: string) => 'menu:media:' + (phone || 'main');
const maxBytes = 16 * 1024 * 1024;

function media(type: BannerType, source: Buffer | { url: string }): Banner {
    return type === 'video' ? { video: source, gifPlayback: true } : { image: source };
}

function urlType(url: string): BannerType {
    return /\.mp4$/i.test(new URL(url).pathname) ? 'video' : 'image';
}

export function resolveBotBanner(sock: any): Banner | null {
    const phone = getBotPhone(sock);
    const value = phone ? getSubBotBanner(phone) : getSetting(mainBannerKey) || global.banner;
    if (!value) return null;
    if (value === 'media:image' || value === 'media:video') {
        const bytes = db.prepare('SELECT value FROM bot_settings WHERE key = ?').get(mediaKey(phone))?.value;
        return bytes instanceof Uint8Array
            ? media(value === 'media:video' ? 'video' : 'image', Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
            : null;
    }
    if (value.startsWith('file:')) {
        const file = value.slice(5);
        return existsSync(file) ? media(/\.mp4$/i.test(file) ? 'video' : 'image', { url: file }) : null;
    }
    const forced = value.match(/^(image|video):(?=https?:\/\/)/i);
    const url = forced ? value.slice(forced[0].length) : value;
    if (!isHttpUrl(url)) return null;
    return media(forced ? forced[1] as BannerType : urlType(url), { url });
}

function isHttpUrl(url: string): boolean {
    try {
        const u = new URL(url);
        return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password;
    } catch {
        return false;
    }
}

function saveBanner(phone: string, value: string, bytes?: Buffer) {
    db.exec('SAVEPOINT yae_banner');
    try {
        if (bytes) {
            db.prepare('INSERT OR REPLACE INTO bot_settings (key, value) VALUES (?, ?)').run(mediaKey(phone), bytes);
        } else {
            deleteSetting(mediaKey(phone));
        }
        if (phone) updateSubBotBannerDB(phone, value);
        else if (value) setSetting(mainBannerKey, value);
        else deleteSetting(mainBannerKey);
    } catch (error) {
        db.exec('ROLLBACK TO yae_banner');
        throw error;
    } finally {
        db.exec('RELEASE yae_banner');
    }
}

export async function changeBanner(msg: any, extra: any, phone = '') {
    const args: string[] = [...(extra?.args || [])];
    const prefix = (global as any).prefix?.[0] || '.';
    const cmd = prefix + (extra?.command || (phone ? 'setbanner' : 'nuevofotobot'));
    const target = phone ? 'de tu subbot' : 'del bot principal';
    const fail = (text: string) => msg.reply(deco('𝗕𝗔𝗡𝗡𝗘𝗥 𝗘𝗥𝗥𝗢𝗥', '⚠️ ' + text));
    const forced = /^(mp4|video|jpg|imagen)$/i.test(args[0] || '') ? args.shift()!.toLowerCase() : '';
    const url = args.join(' ').trim();
    let value = '';
    let bytes: Buffer | undefined;
    try {
        if (!forced && /^(reset|restablecer)$/i.test(url)) {
            saveBanner(phone, '');
            return msg.reply(deco('𝗕𝗔𝗡𝗡𝗘𝗥', `🪷 Banner predeterminado ${target} restaurado.`));
        }
        if (url) {
            if (url.length > 500 || /\s/.test(url) || !isHttpUrl(url)) {
                return fail('Usa un enlace HTTP o HTTPS directo de hasta 500 caracteres.');
            }
            const type = /^(mp4|video)$/.test(forced) ? 'video' : 'image';
            value = forced ? type + ':' + url : url;
        } else {
            const item = [msg, msg.quoted].find(m => ['videoMessage', 'imageMessage'].includes(m?.type));
            if (!item) {
                return msg.reply(deco('𝗖𝗔𝗠𝗕𝗜𝗔𝗥 𝗕𝗔𝗡𝗡𝗘𝗥',
                    `🪷 Cambia el banner ${target}.\n\n> ${cmd} https://ejemplo.com/banner.jpg\n` +
                    `> ${cmd} https://ejemplo.com/banner.mp4\n> ${cmd} reset\n\n` +
                    `También puedes responder a una imagen o un MP4 de hasta 16 MB con *${cmd}*.`));
            }
            const content = item.msg || item.message?.[item.type];
            if (Number(content?.fileLength) > maxBytes) return fail('El archivo supera los 16 MB.');
            bytes = await item.download();
            if (!bytes?.length || bytes.length > maxBytes) return fail('No pude descargar el archivo o supera los 16 MB.');
            const video = item.type === 'videoMessage';
            const mime = (await fileTypeFromBuffer(bytes))?.mime;
            if (video && mime !== 'video/mp4') return fail('El video debe estar en formato MP4.');
            if (!video && !mime?.startsWith('image/')) return fail('No pude reconocer la imagen.');
            value = video ? 'media:video' : 'media:image';
        }
        saveBanner(phone, value, bytes);
    } catch {
        return fail('No pude guardar el banner. Intenta de nuevo.');
    }
    return msg.reply(deco('𝗕𝗔𝗡𝗡𝗘𝗥 𝗔𝗖𝗧𝗨𝗔𝗟𝗜𝗭𝗔𝗗𝗢',
        `🪷 El banner ${target} se actualizó y ya se aplica en el menú.\n📌 Se conserva al reiniciar.`));
}
