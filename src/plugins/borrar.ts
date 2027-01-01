export const command = ['borrar', 'purgar', 'del'];
export const category = 'group';
export const description = 'Borra mensajes de otros en el grupo (bot admin).';
export const botAdmin = true;

const CAPTURA = new Map<string, any[]>();
let enganchado = false;
let activo = false;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

function enganchar(sock: any) {
    if (enganchado) return;
    enganchado = true;
    sock.ev.on('messages.upsert', ({ messages }: any) => {
        for (const m of messages || []) {
            const jid = m?.key?.remoteJid || '';
            if (!jid.endsWith('@g.us')) continue;
            if (m.key.fromMe || !m.key.id) continue;
            if (m.message?.protocolMessage) continue;       // ya borrado
            const arr = CAPTURA.get(jid) || [];
            if (arr.length < 3000) arr.push(m.key);
            CAPTURA.set(jid, arr);
        }
    });
}

async function borrar(sock: any, chat: string, keys: any[], panel: any, solo?: string) {
    let ok = 0, fallos = 0;
    activo = true;
    for (const key of keys) {
        if (!activo) break;
        if (solo && !String(key.participant || '').includes(solo)) continue;
        try {
            await sock.sendMessage(chat, { delete: key });
            ok++;
        } catch {
            fallos++;
        }
        if (ok % 10 === 0) {
            await sock.sendMessage(chat, { text: `🧹 ${ok} borrados · ${fallos} fallos`, edit: panel.key }).catch(() => {});
        }
        await dormir(400);
    }
    activo = false;
    return { ok, fallos };
}

export default async function (sock: any, msg: any, extra: any) {
    if (!msg.isGroup) return msg.reply('Solo funciona en grupos.');

    const sub = (extra.args[0] || '').toLowerCase();
    const solo = extra.args[1] ? extra.args[1].replace(/[^\d]/g, '') : undefined;

    if (sub === 'stop') { activo = false; return msg.reply('🛑 parado'); }

    if (sub === 'escuchar') {
        enganchar(sock);
        return msg.reply('👂 Capturando mensajes ajenos en este grupo. Usa `.borrar ahora` cuando quieras.');
    }

    if (sub === 'ahora') {
        enganchar(sock);
        const cola = CAPTURA.get(msg.from) || [];
        if (!cola.length) return msg.reply('📭 No he capturado nada todavía. Activa `.borrar escuchar` primero.');
        const panel = await sock.sendMessage(msg.from, { text: `🧹 borrando ${cola.length}…` });
        const r = await borrar(sock, msg.from, cola, panel, solo);
        CAPTURA.set(msg.from, []);
        return sock.sendMessage(msg.from, { text: `🏁 ${r.ok} borrados · ${r.fallos} fallos` });
    }

    // .borrar <n>  → historial
    const n = Math.min(Number(sub) || 20, 200);
    const panel = await sock.sendMessage(msg.from, { text: `🧹 leyendo historial…` });
    let viejos: any[] = [];
    try {
        viejos = (await sock.loadMessages(msg.from, n)) || [];
    } catch { }

    if (!viejos.length) {
        await sock.sendMessage(msg.from, {
            text: '📭 El store no tiene historial. Usa `.borrar escuchar`, deja pasar mensajes y luego `.borrar ahora`.',
            edit: panel.key,
        }).catch(() => {});
        return;
    }

    const keys = viejos.filter((m: any) => m?.key?.id && !m.key.fromMe && !m.message?.protocolMessage).map((m: any) => m.key);
    const r = await borrar(sock, msg.from, keys, panel, solo);
    await sock.sendMessage(msg.from, { text: `🏁 ${r.ok} borrados · ${r.fallos} fallos`, edit: panel.key }).catch(() => {});
}
