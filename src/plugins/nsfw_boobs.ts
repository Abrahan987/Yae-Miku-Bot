import { sendNsfwMedia } from '../lib/nsfw.ts';

export const command = ['boobs', 'tetas', 'teta'];
export const category = 'nsfw';
export const description = 'Envía contenido NSFW.';

export default async function (sock: any, msg: any) {
    try {
        await sendNsfwMedia(
            sock,
            msg,
            'https://api.delirius.online/nsfw/boobs',
            '🔞 Aquí tenés tus tetas 🔥'
        );
    } catch (error: any) {
        console.error('[NSFW BOOBS]:', error?.message || error);
        await msg.reply('🔞 No pude obtener el contenido ahora. Inténtalo más tarde.');
    }
}
