import { createMentions } from '../lib/mentions.ts';
import { db } from '../lib/database.ts';

export const command = ['clear'];
export const category = 'admin';
export const description = 'Lista los usuarios sin mensajes registrados en el grupo.';
export const admin = true;
export const botAdmin = false;

export default async function (sock: any, msg: any, extra: any) {
    if (!msg.isGroup) {
        return msg.reply('🍓 Este comando solo funciona en grupos.');
    }

    const chatId = msg.from || msg.chat;

    try {
        const metadata = await sock.groupMetadata(chatId);
        const participants: any[] = metadata?.participants || [];
        const tags = createMentions(chatId, sock, msg, participants);
        const rows = db
            .prepare('SELECT userJid, message_count FROM message_stats WHERE groupJid = ?')
            .all(chatId) as any[];

        const activos = new Set(tags.ids(rows.filter(r => r.message_count > 0).map(r => r.userJid)));
        const miembros = participants.filter(p => p && !p.admin).map(p =>
            typeof p === 'string' ? p : p?.id || p?.lid || p?.phoneNumber
        );
        const jids = tags.ids(miembros).filter(jid => !activos.has(jid));
        if (!jids.length) {
            return msg.reply('✅ No hay usuarios inactivos en este grupo.');
        }

        let texto = `🪷 *USUARIOS INACTIVOS*\n\n🍥 Total: ${jids.length}\n\n`;
        for (const jid of jids) {
            texto += `> ${tags.tag(jid)}\n`;
        }

        return sock.sendMessage(chatId, { text: texto, mentions: jids }, { quoted: msg });
    } catch (error: any) {
        console.error('[CLEAR ERROR]:', error);
        return msg.reply('⚠️ Ocurrió un error al buscar inactivos.');
    }
}
