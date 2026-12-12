import { createMentions } from '../lib/mentions.ts';
import { getPartner, marry, divorce, toNum, toJid } from '../lib/marry.ts';
import { resolveTarget } from '../lib/participants.ts';

export const command = ['marry', 'casarse', 'divorce', 'divorciarse'];
export const category = 'economia';
export const description = 'Proponer o aceptar matrimonio, o divorciarte.';
export const admin = false;
export const botAdmin = false;

const PROPOSAL_MS = 120000;
// pendientes: numero de quien recibe -> { from, expires }
const proposals = new Map<string, { from: string; expires: number }>();

const deco = (title: string, body: string) =>
    `${(global as any).namebot}\n\n🍓͜ᩧ𑂳ᰍ  ${title}\n\n${body}\n\nꨄ︎ ${(global as any).nmcreador}`;

export default async function (sock: any, msg: any, extra: any) {
    const chatId = msg.from || msg.chat;
    const p = (global as any).prefix?.[0] || '.';
    const cmd = String(extra?.command || '').toLowerCase();
    const me = toNum(msg.sender);
    const mentions = createMentions(chatId, sock, msg);
    const liveJids = new Map<string, string>([[me, msg.sender]]);
    const jidOf = (num: string) => liveJids.get(num) || toJid(num);
    const tag = (num: string) => mentions.tag(jidOf(num));
    const recipients = (...nums: string[]) => mentions.ids(nums.map(jidOf));

    // ---------- DIVORCIO ----------
    if (cmd === 'divorce' || cmd === 'divorciarse') {
        const ex = divorce(me);
        if (!ex) {
            return sock.sendMessage(chatId, { text: deco('𝙳𝙸𝚅𝙾𝚁𝙲𝙸𝙾', '🪷 No estás casado con nadie.') }, { quoted: msg });
        }
        return sock.sendMessage(
            chatId,
            {
                text: deco('𝙳𝙸𝚅𝙾𝚁𝙲𝙸𝙾', `💔 ${tag(me)} y ${tag(ex)} ya no están casados.`),
                mentions: recipients(me, ex)
            },
            { quoted: msg }
        );
    }

    // ---------- MATRIMONIO ----------
    const resolved = await resolveTarget(sock, msg, chatId, extra?.participants);

    if (!resolved.raw) {
        return sock.sendMessage(
            chatId,
            { text: deco('𝙼𝙰𝚁𝚁𝚈', `🪷 Menciona o responde a la persona.\n> ${p}marry @usuario\n\nPara aceptar, la otra persona usa el mismo comando mencionándote.\nPara terminar: ${p}divorce`) },
            { quoted: msg }
        );
    }

    try {
        const targetJid = resolved.key || resolved.resolved;
        const target = toNum(targetJid);

        if (!target) {
            return sock.sendMessage(chatId, { text: deco('𝙼𝙰𝚁𝚁𝚈', '🪷 No pude identificar a esa persona.') }, { quoted: msg });
        }
        liveJids.set(target, targetJid);
        if (target === me) {
            return sock.sendMessage(chatId, { text: deco('𝙼𝙰𝚁𝚁𝚈', '🪷 No puedes casarte contigo mismo.') }, { quoted: msg });
        }

        const myPartner = getPartner(me);
        if (myPartner) {
            return sock.sendMessage(
                chatId,
                { text: deco('𝙼𝙰𝚁𝚁𝚈', `🪷 Ya estás casado con ${tag(myPartner)}.\n> Usa ${p}divorce si quieres terminar.`), mentions: recipients(myPartner) },
                { quoted: msg }
            );
        }

        const theirPartner = getPartner(target);
        if (theirPartner) {
            return sock.sendMessage(
                chatId,
                { text: deco('𝙼𝙰𝚁𝚁𝚈', `🪷 ${tag(target)} ya está casado con ${tag(theirPartner)}.`), mentions: recipients(target, theirPartner) },
                { quoted: msg }
            );
        }

        // ¿la otra persona ya me había propuesto? entonces acepto
        const pending = proposals.get(me);
        if (pending && pending.from === target && pending.expires > Date.now()) {
            proposals.delete(me);
            marry(me, target);
            return sock.sendMessage(
                chatId,
                {
                    text: deco('𝙼𝙰𝚁𝚁𝚈', `💍 ¡Se han casado!\n\n🪷 ${tag(me)} 💖 ${tag(target)}\n\nAhora aparecerán como pareja en su perfil.`),
                    mentions: recipients(me, target)
                },
                { quoted: msg }
            );
        }

        // nueva propuesta
        proposals.set(target, { from: me, expires: Date.now() + PROPOSAL_MS });
        return sock.sendMessage(
            chatId,
            {
                text: deco(
                    '𝙿𝚁𝙾𝙿𝚄𝙴𝚂𝚃𝙰',
                    `💌 ${tag(me)} le propuso matrimonio a ${tag(target)}.\n\n` +
                    `🪷 Para aceptar, usa *${p}marry* y menciona a quien te hizo la propuesta.\n` +
                    `⏳ La propuesta expira en 2 minutos.`
                ),
                mentions: recipients(me, target)
            },
            { quoted: msg }
        );
    } catch (error: any) {
        console.error('[MARRY ERROR]:', error);
        return msg.reply('⚠️ Ocurrió un error al procesar el matrimonio.');
    }
}
