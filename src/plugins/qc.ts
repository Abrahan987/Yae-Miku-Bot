import sharp from 'sharp'
import webp from 'node-webpmux'
import { displayUserName } from '../lib/display-name.ts'

export const command = ['qc', 'quote']
export const category = 'stickers'
export const description = 'Convierte un mensaje en sticker con nombre y foto.'

async function addExif(buffer: Buffer, packname: string, author: string, emoji = '💬'): Promise<Buffer> {
    const img = new (webp as any).Image();
    await img.load(buffer);

    const json = {
        'sticker-pack-id': `yae-miku-${Date.now()}`,
        'sticker-pack-name': packname,
        'sticker-pack-publisher': author,
        emojis: [emoji]
    };

    const exifAttr = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8');
    const exif = Buffer.concat([exifAttr, jsonBuff]);
    exif.writeUIntLE(jsonBuff.length, 14, 4);

    img.exif = exif;
    return await img.save(null);
}

export default async function (sock: any, msg: any, extra: any) {
    const q = msg.quoted
    const own = (extra.args || []).join(' ').trim()
    // Con cita se usa el texto real; sin cita, el texto y el nombre son los de quien escribe
    const raw = q ? q.body?.trim() : own
    if (!raw) return msg.reply('🍓 Responde a un mensaje o escribe: .qc tu texto')

    const author = q ? q.sender : msg.sender
    const nameOf = (jid: string) => {
        let name = 'Usuario'
        try { name = displayUserName(jid, msg, sock) } catch (error: any) { console.warn('[QC]', error.message) }
        return /^[+\d\s]*$/.test(name) ? 'Usuario' : name
    }
    const name = nameOf(author)
    const text = raw.replace(/@(\d{5,20})/g, (_: string, num: string) => {
        const jid = [...(q?.mentionedJidRaw || []), ...(q?.mentionedJid || []), ...(msg.mentionedJidRaw || [])]
            .find((id: string) => id.startsWith(num)) || `${num}@lid`
        return `@${nameOf(jid)}`
    })

    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const chars = Array.from(text.replace(/\s+/g, ' '))
    const lines: string[] = []
    while (chars.length && lines.length < 8) {
      let cut = Math.min(24, chars.length)
      const space = chars.slice(0, 25).lastIndexOf(' ')
      if (chars.length > 24 && space > 0) cut = space
      lines.push(chars.splice(0, cut).join('').trim())
    }
    if (chars.length) lines[7] += '…'

    let photo: Buffer
    try {
      const url = await sock.profilePictureUrl(author, 'image')
      photo = Buffer.from(await (await fetch(url)).arrayBuffer())
      await sharp(photo).metadata()
    } catch {
      photo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#888"/></svg>')
    }
    const mask = Buffer.from('<svg width="80" height="80"><circle cx="40" cy="40" r="40"/></svg>')
    const avatar = await sharp(photo).resize(80, 80).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()

    const height = 90 + lines.length * 40
    const top = Math.round((512 - height) / 2)
    const bubble = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" font-family="sans-serif"><rect x="96" y="' + top + '" width="412" height="' + height + '" rx="24" fill="#202c33"/><text x="116" y="' + (top + 42) + '" font-size="28" font-weight="bold" fill="#ff7ab2">' + esc(Array.from(name).slice(0, 20).join('')) + '</text>' + lines.map((l: string, i: number) => '<text x="116" y="' + (top + 90 + i * 40) + '" font-size="30" fill="#fff">' + esc(l) + '</text>').join('') + '</svg>')

    const sticker = await sharp(bubble).composite([{ input: avatar, left: 6, top }]).webp().toBuffer()
    // Misma marca de agua que .s y .sa
    const namebot = (global as any).namebot || 'Yae Miku Bot'
    const creator = (global as any).nmcreador || ''
    const marked = await addExif(sticker, namebot, `Creador: ${creator}\nUsuario: ${msg.pushName || 'Usuario'}`)
    await sock.sendMessage(msg.from, { sticker: marked }, { quoted: msg })
}
