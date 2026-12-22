import { withGacha, y, getGlobalHarem, resolveTarget, paginate, pageArg } from '../lib/gacha.ts';

export const command = ['harem', 'waifus', 'claims'];
export const category = 'gacha';
export const description = 'Ver tus personajes reclamados en todos los grupos.';

export default withGacha(async ({ tag, sock, msg, userJid, args, extra, participants, reply, send }) => {
    const target = await resolveTarget(sock, msg, participants) || userJid;
    const name = tag(target);
    const { rows, count } = await getGlobalHarem(sock, target);

    if (!count) {
        const text = target === userJid ? 'No tienes personajes reclamados.' : `*${name}* no tiene personajes reclamados.`;
        return send(y('HAREM', text), [target]);
    }

    rows.sort((a, b) => b.value - a.value);
    const page = paginate(rows, pageArg(args), 50);
    if (!page) return reply('HAREM', `Página no válida. Hay un total de *${Math.max(1, Math.ceil(rows.length / 50))}* páginas.`);

    let body = `Usuario: *${name}*\n♡ Personajes: *(${count})*\n\n`;
    body += page.items.map((r) => `» *${r.name}*${r.copies > 1 ? ` ×${r.copies}` : ''} (*${r.value.toLocaleString()}*)`).join('\n');
    body += `\n\n⌦ _Página *${page.page}* de *${page.totalPages}*_`;
    if (page.page < page.totalPages) body += `\n> Usa *${extra.command} ${page.page + 1}* para ver la siguiente página.`;

    return send(y('HAREM', body), [target]);
});
