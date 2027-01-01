import { displayUserName } from '../lib/display-name.ts';

export const command = ['ping', 'p', 'speed'];
export const category = 'info';
export const description = 'Muestra el tiempo del envío anterior y el estado del bot.';
export const needsGroupMetadata = false;

const pingGlobal = globalThis as typeof globalThis & {
    __yaePingLastSend?: Map<string, number>;
};
const lastSend = pingGlobal.__yaePingLastSend ??= new Map<string, number>();

function getSocketKey(sock: any): string {
    const id = sock.user?.id || sock.subbotPhone;
    return id ? String(id).split(':')[0].split('@')[0] : 'main';
}

export default async function (sock: any, msg: any, extra: any, db: any) {
    const pluginStart = process.hrtime.bigint();
    const userData = (await db.getUser()) || {};
    const totalCmds = db.incrementCommandCount();
    const processingMs = Number(process.hrtime.bigint() - pluginStart) / 1e6;

    const socketKey = getSocketKey(sock);
    const previous = lastSend.get(socketKey);
    const responseText = `*🏓 PONG!*

⚡ *Envío anterior de ping (socket):* \`${previous === undefined ? 'Primera muestra' : previous.toFixed(1) + ' ms'}\`
🧠 *Procesamiento del comando:* \`${processingMs.toFixed(1)} ms\`

👤 *Usuario:* ${displayUserName(msg.sender, msg, sock, userData.name)}
🪙 *¥enes:* \`${Number(userData.yen || 0)}\`
📊 *Comandos ejecutados:* \`${totalCmds}\``;

    const responseStart = process.hrtime.bigint();
    await sock.sendMessage(msg.from, { text: responseText }, { quoted: msg });
    lastSend.delete(socketKey);
    lastSend.set(socketKey, Number(process.hrtime.bigint() - responseStart) / 1e6);
    if (lastSend.size > 256) {
        const oldest = lastSend.keys().next().value;
        if (oldest) lastSend.delete(oldest);
    }
}
