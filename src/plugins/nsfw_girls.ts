import { sendNsfwMedia } from '../lib/nsfw.ts';

export const command = ['girls', 'girl'];
export const category = 'nsfw';
export const description = 'Envía contenido NSFW.';

export default async function (sock: any, msg: any) {
    try {
        await sendNsfwMedia(
            sock,
            msg,
            'https://yae-media-api.onrender.com/nsfw?categoria=girls',
            '🔞 Aquí tenés a tu girl 🔥'
        );
    } catch (error: any) {
        console.error('[NSFW GIRLS]:', error?.message || error);
        await msg.reply('🔞 No pude obtener el contenido ahora. Inténtalo más tarde.');
    }
}
