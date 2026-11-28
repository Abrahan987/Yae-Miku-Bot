import { sendNsfwMedia } from '../lib/nsfw.ts';

export const command = ['nsfwtiktok', 'ttnsfw'];
export const category = 'nsfw';
export const description = 'Envía un video NSFW de TikTok.';

export default async function (sock: any, msg: any) {
    try {
        await sendNsfwMedia(
            sock,
            msg,
            'https://api.delirius.online/nsfw/tiktok',
            '🔞 Aquí tenés tu video hot de TikTok 🔥'
        );
    } catch (error: any) {
        console.error('[NSFW TIKTOK]:', error?.message || error);
        await msg.reply('🔞 No pude obtener el contenido ahora. Inténtalo más tarde.');
    }
}
