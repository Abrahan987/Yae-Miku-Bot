import { displayUserName } from '../lib/display-name.ts';

export const command = ['ping', 'p', 'speed'];
export const category = 'info';
export const description = 'Muestra el tiempo del envío anterior y el estado del bot.';
export const needsGroupMetadata = false;

const lastSend = new WeakMap<object, number>();

export default async function (sock: any, msg: any, extra: any, db: any) {
    const pluginStart = process.hrtime.bigint();
    const userData = (await db.getUser()) || {};
    const totalCmds = db.incrementCommandCount();
    const processingMs = Number(process.hrtime.bigint() - pluginStart) / 1e6;

    const previous = lastSend.get(sock);
    const responseText = `*🏓 PONG!*

⚡ *Envío anterior de ping (socket):* \`${previous === undefined ? 'Primera muestra' : previous.toFixed(1) + ' ms'}\`
🧠 *Procesamiento del comando:* \`${processingMs.toFixed(1)} ms\`

👤 *Usuario:* ${displayUserName(msg.sender, msg, sock, userData.name)}
🪙 *¥enes:* \`${Number(userData.yen || 0)}\`
📊 *Comandos ejecutados:* \`${totalCmds}\``;

    const responseStart = process.hrtime.bigint();
    await sock.sendMessage(msg.from, { text: responseText }, { quoted: msg });
    lastSend.set(sock, Number(process.hrtime.bigint() - responseStart) / 1e6);
}
