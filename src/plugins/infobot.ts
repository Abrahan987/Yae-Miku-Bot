import { getActiveBotSockets } from '../lib/botcontext.ts';
import { resolveBotName } from '../lib/subbot_config.ts';
import { cardPrefix, sendYaeCard } from '../lib/yae-card.ts';
import { commandMap } from '#loader';

export const command = ['infobot', 'infoboto', 'status'];
export const category = 'info';
export const description = 'Consulta la información y el estado de Yae.';
export const needsGroupMetadata = false;
export const menu = [
    { command: ['infobot'], description: 'Información del bot y sus comandos.' },
    { command: ['status'], description: 'Tiempo activo, memoria y conexiones.' }
];

function uptime() {
    const seconds = Math.floor(process.uptime());
    const days = Math.floor(seconds / 86400);
    const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
        .map(n => String(n).padStart(2, '0')).join(':');
    return days ? `${days}d ${time}` : time;
}

const mib = (bytes: number) => (bytes / 1048576).toFixed(1) + ' MiB';

export default async function (sock: any, msg: any, extra: any) {
    const name = resolveBotName(sock, global.namebot || 'Yae Miku Bot');
    const type = sock.subbotPhone ? 'Subbot' : 'Principal';
    if (extra.command === 'status') {
        const mem = process.memoryUsage();
        const subs = getActiveBotSockets().filter(bot => bot.subbotPhone).length;
        return sendYaeCard(sock, msg, {
            title: 'Estado del bot', name, detail: type + '  /  En línea',
            note: '🪷 Recursos del proceso compartido por Yae y sus subbots.',
            metrics: [
                ['Tiempo activo', uptime()], ['RAM del proceso', mib(mem.rss)],
                ['Heap en uso', mib(mem.heapUsed)], ['Heap total', mib(mem.heapTotal)],
                ['Subbots activos', String(subs)], ['Node.js', process.version]
            ],
            buttons: [['Latencia', 'ping'], ['Info del bot', 'infobot'], ['Mi perfil', 'perfil']]
        });
    }
    return sendYaeCard(sock, msg, {
        title: 'Información del bot', name, detail: type + '  /  V2 TEST',
        note: `🪷 Usa *${cardPrefix()}menu* para explorar los comandos de Yae.`,
        metrics: [
            ['Creador', 'ABRAHAN-M'], ['Librería', 'Yae-Baileys'],
            ['Comandos y alias', String(commandMap.size)], ['Prefijo', cardPrefix()],
            ['Conexión', type], ['Tiempo activo', uptime()]
        ],
        buttons: [['Abrir menú', 'menu'], ['Estado', 'status'], ['Creador', 'owner']]
    });
}
