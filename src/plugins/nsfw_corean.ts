import { sendNsfwMedia } from '../lib/nsfw.ts';

export const command = ['corean', 'coreana'];
export const category = 'nsfw';
export const description = 'Envía contenido NSFW coreano.';

export default async function (sock: any, msg: any) {
    try {
        await sendNsfwMedia(
            sock,
            msg,
            'https://yae-media-api.onrender.com/nsfw?categoria=coreanas',
            '🔞 Aquí tenés a tu coreana 🔥'
        );
    } catch (error: any) {
        console.error('[NSFW COREAN]:', error?.message || error);
        await msg.reply('🔞 No pude obtener el contenido ahora. Inténtalo más tarde.');
    }
}
