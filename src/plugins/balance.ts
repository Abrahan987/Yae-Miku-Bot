import { displayUserName, knownUserAddresses } from '../lib/display-name.ts';
import { getUserBalance, db, getCooldown } from '../lib/database.ts';
import { createMentions } from '../lib/mentions.ts';
import { resolveTarget } from '../lib/participants.ts';
import { decodeJid } from '#simple';
import { displayUsername, USyncQuery, USyncUser, validateUsername } from 'baileys';
import { LRUCache } from 'lru-cache';

export const command = ['balance', 'bal', 'saldo', 'dinero', 'economyboard', 'eboard', 'baltop', 'einfo', 'cooldowns', 'economyinfo', 'infoeconomy'];
export const category = 'economia';
export const description = 'Ver tu saldo de yen.';
export const admin = false;
export const botAdmin = false;

function formatCooldown(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const parts: string[] = [];
    if (days) parts.push(`${days}d`);
    if (hours) parts.push(`${hours}h`);
    if (mins) parts.push(`${mins}m`);
    if (secs || parts.length === 0) parts.push(`${secs}s`);
    return parts.join(' ');
}

function formatYen(value: string | number | bigint | null | undefined): string {
    const amount = BigInt(value || 0);
    return amount.toLocaleString();
}

// Cache each pending lookup as well as its result so repeated rankings share one WhatsApp query.
const directoryCache = new WeakMap<object, LRUCache<string, Promise<string>>>();

async function lookupBoardUsernames(sock: any, jids: string[]): Promise<Map<string, string>> {
    const handles = new Map<string, string>();
    const ids = [...new Set(jids)].filter(id => /^\d+@(?:s\.whatsapp\.net|lid)$/.test(id));
    if (!ids.length || typeof sock?.executeUSyncQuery !== 'function') return handles;
    let cache = directoryCache.get(sock);
    if (!cache) {
        cache = new LRUCache({ max: 1000, ttl: 5 * 60_000 });
        directoryCache.set(sock, cache);
    }
    const pending = new Set(ids.filter(id => !cache.has(id)));
    if (pending.size) {
        const query = new USyncQuery().withUsernameProtocol();
        for (const id of pending) query.withUser(new USyncUser().withId(id));
        const batch = Promise.resolve().then(() => sock.executeUSyncQuery(query)).then(result => {
            const names = new Map<string, string>();
            for (const contact of result?.list || []) {
                const id = decodeJid(contact.id);
                if (pending.has(id) && validateUsername(contact.username).isValid) {
                    names.set(id, displayUsername(contact.username));
                }
            }
            return names;
        }).catch(() => new Map<string, string>());
        for (const id of pending) cache.set(id, batch.then(names => names.get(id) || ''));
    }
    const lookups = ids.map(async id => {
        const handle = await cache.get(id);
        if (handle) handles.set(id, handle);
    });
    // A slow directory must not keep users waiting for their balances.
    let timer: ReturnType<typeof setTimeout>;
    try {
        await Promise.race([Promise.all(lookups), new Promise<void>(done => { timer = setTimeout(done, 1500); })]);
    } finally {
        clearTimeout(timer);
    }
    return handles;
}

export default async function (sock: any, msg: any, extra: any) {
    const sender = msg.sender;

    try {
        const action = String(extra.command || '').toLowerCase();
        if (['economyboard', 'eboard', 'baltop'].includes(action)) {
            const limit = Math.max(1, Math.min(parseInt(extra.args[0], 10) || 10, 50));
            const rows = db.prepare(`
                SELECT CAST(rowid AS TEXT) AS accountId, jid, name, CAST(yen AS TEXT) AS yen, CAST(bank AS TEXT) AS bank
                FROM users
                WHERE yen + bank > 0
                ORDER BY yen + bank DESC
                LIMIT ?
            `).all(limit) as any[];
            if (!rows.length) return msg.reply('❌ No hay datos disponibles en el ranking económico.');
            const chat = msg.from || msg.chat;
            const participants = msg.isGroup ? extra.participants || extra.groupMetadata?.participants || [] : [];
            const tags = createMentions(chat, sock, msg, participants);
            const members = new Map(participants.map((p: any) => [decodeJid(p?.id), p] as const));
            const entries = rows.map(row => {
                const memberId = members.size
                    ? tags.ids(knownUserAddresses(row.jid)).find(id => members.has(id))
                    : undefined;
                const hint = (memberId && members.get(memberId)) || row.name;
                return { row, memberId, name: displayUserName(row.jid, msg, sock, hint) };
            });
            const handles = await lookupBoardUsernames(sock, entries
                .filter(entry => !entry.memberId && entry.name === 'Usuario')
                .map(entry => decodeJid(entry.row.jid)));
            const mentions = new Set<string>();
            let text = `🍓 *ECONOMY BOARD*\n\n`;
            entries.forEach(({ row, memberId, name }, index) => {
                const total = BigInt(row.yen || 0) + BigInt(row.bank || 0);
                let label = handles.get(decodeJid(row.jid)) || name;
                if (memberId) {
                    const mention = tags.tag(memberId);
                    mentions.add(memberId);
                    if (label === 'Usuario' || label === mention) label = mention;
                    else label = `${mention} (${label})`;
                } else if (label === 'Usuario') {
                    const phone = /^(\d{5,})@s\.whatsapp\.net$/.exec(decodeJid(row.jid));
                    label = `Cuenta #${row.accountId}` + (phone ? ` (…${phone[1].slice(-4)})` : '');
                }
                text += `${index + 1}. *${label}* — ¥${formatYen(total)}\n`;
            });
            return mentions.size
                ? sock.sendMessage(chat, { text, mentions: [...mentions] }, { quoted: msg })
                : msg.reply(text);
        }
        if (['einfo', 'cooldowns', 'economyinfo', 'infoeconomy'].includes(action)) {
            const now = Date.now();
            const keys = ['daily', 'weekly', 'monthly', 'coffer', 'work', 'crime', 'slut', 'mine', 'fish', 'hunt', 'adventure', 'dungeon', 'invoke', 'steal', 'bet'];
            let text = `🍓 *INFORMACIÓN ECONÓMICA*\n\n`;
            for (const key of keys) {
                const until = getCooldown(sender, key);
                text += `• ${key}: *${until > now ? formatCooldown(until - now) : 'Disponible'}*\n`;
            }
            return msg.reply(text);
        }
        const resolved = await resolveTarget(sock, msg, msg.from, extra?.participants);
        const target = resolved.key || resolved.resolved || sender;
        const user = getUserBalance(target);
        const displayName = displayUserName(target, msg, sock, user.name);

        return msg.reply(
            `💰 *SALDO DE YEN*\n\n` +
            `🪷 Usuario: *${displayName}*\n` +
            `💵 Dinero: *¥${formatYen(user.yen)}*\n` +
            `🏦 Banco: *¥${formatYen(user.bank)}*`
        );
    } catch (error: any) {
        console.error('[BALANCE ERROR]:', error);
        return msg.reply('⚠️ Ocurrió un error al obtener tu saldo.');
    }
}
