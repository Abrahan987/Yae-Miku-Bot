import webp from 'node-webpmux';

export const command = ['wm', 'take'];
export const category = 'stickers';
export const description = 'Cambia el nombre del paquete y el autor de un sticker.';
export const menu = [
    { command: ['wm', 'take'], description: 'Cambia el nombre de un sticker.' }
];
export const admin = false;
export const botAdmin = false;

async function setMetadata(buffer: Buffer, packname: string, author: string): Promise<Buffer> {
    const image = new (webp as any).Image();
    await image.load(buffer);

    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': `yae-miku-${Date.now()}`,
        'sticker-pack-name': packname,
        'sticker-pack-publisher': author,
        emojis: ['🪷']
    }), 'utf-8');
    const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const exif = Buffer.concat([header, json]);
    exif.writeUIntLE(json.length, 14, 4);

    image.exif = exif;
    return image.save(null);
}

export default async function (sock: any, msg: any, extra: any) {
    const prefix = global.prefix?.[0] || '.';

    if (msg.quoted?.type !== 'stickerMessage') {
        return msg.reply(`🪷 *𝗪𝗠*\n\n🍓 Responde a un sticker:\n> ${prefix}wm Paquete | Autor`);
    }

    const [pack = '', author = ''] = (extra?.args || [])
        .join(' ')
        .split(/[|•]/)
        .map((part: string) => part.trim());

    try {
        const buffer = await msg.quoted.download();
        if (!buffer?.length) throw new Error('No se pudo descargar el sticker');

        const sticker = await setMetadata(
            buffer,
            pack || msg.pushName || global.namebot,
            author
        );

        return await sock.sendMessage(msg.from, { sticker }, { quoted: msg });
    } catch (error: any) {
        console.error('[WM]', error?.message || error);
        return msg.reply('🍥 No se pudo cambiar el nombre de ese sticker.');
    }
}
