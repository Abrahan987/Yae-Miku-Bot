export const command = ['masacre'];
export const category = 'tools';
export const description = 'Borra para todos todo el historial que el bot alcance.';
export const owner = true;

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function normalizarJid(jid: any): string {
    return String(jid || '')
        .split(':')[0]
        .split('@')[0]
        .replace(/\D/g, '');
}

function esAdmin(p: any): boolean {
    return p?.admin === 'admin' || p?.admin === 'superadmin';
}

export default async function (sock: any, msg: any, extra: any) {
    const a: string[] = extra?.args ?? [];
    const jid = a[0]?.includes('@') ? a[0] : msg.from;
    const topeVueltas = Math.min(Number(a[1]) || 20, 60);
    const esGrupo = String(jid).endsWith('@g.us');

    let admin = false;

    if (esGrupo) {
        const meta = await sock.groupMetadata(jid).catch(() => null);

        if (!meta) {
            return msg.reply('❌ No pude obtener la información del grupo.');
        }

        const idsBot = new Set<string>();

        const botId = sock.user?.id;
        const botLid = sock.user?.lid;

        if (botId) idsBot.add(normalizarJid(botId));
        if (botLid) idsBot.add(normalizarJid(botLid));

        const participante = meta.participants?.find((p: any) => {
            const idsParticipante = [
                p?.id,
                p?.jid,
                p?.lid
            ]
                .filter(Boolean)
                .map(normalizarJid);

            return idsParticipante.some((id: string) => idsBot.has(id));
        });

        admin = esAdmin(participante);

        if (!admin) {
            return msg.reply(
                '❌ Necesito ser administrador del grupo para ejecutar la masacre.'
            );
        }
    }

    await msg.reply('🔪 masacre iniciada');

    const vistos = new Set<string>();
    let n = 0;
    let vacias = 0;

    for (let v = 1; v <= topeVueltas; v++) {
        const lote = await sock.loadMessages(jid, 200 * v).catch(() => []);

        const nuevos = lote.filter(
            (m: any) =>
                m?.key?.id &&
                !vistos.has(m.key.id) &&
                (
                    esGrupo && admin
                        ? true
                        : m.key.fromMe
                )
        );

        if (!nuevos.length) {
            vacias++;

            if (vacias >= 2) break;

            await dormir(800);
            continue;
        }

        vacias = 0;

        for (const m of nuevos) {
            vistos.add(m.key.id);

            sock
                .sendMessage(jid, { delete: m.key })
                .then(() => n++)
                .catch(() => {});
        }

        await dormir(700);
    }

    await dormir(1500);

    await msg.reply(`🏁 ${n} mensajes borrados`);
}
