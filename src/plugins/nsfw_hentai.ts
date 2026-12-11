import { sendNsfwMedia } from '../lib/nsfw.ts';

export const command = ['hentai', 'hent'];
export const category = 'nsfw';
export const description = 'Envía una imagen NSFW de hentai.';

export default async function (sock: any, msg: any) {
    try {
        await sendNsfwMedia(
            sock,
            msg,
            'https://yae-media-api.onrender.com/nsfw?categoria=hentai',
            '🔞 Aquí tenés tu imagen hentai 🔥'
        );
    } catch (error: any) {
        console.error('[NSFW HENTAI]:', error?.message || error);
        await msg.reply('🔞 No pude obtener el contenido ahora. Inténtalo más tarde.');
    }
}
