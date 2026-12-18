import { fileURLToPath } from 'node:url';
import axios from 'axios';

// Yae Miko, Genshin Impact © COGNOSPHERE — https://www.hoyolab.com/article/16367967
const background = fileURLToPath(new URL('../assets/yae-v2.webp', import.meta.url));
const footer = 'Yae-Baileys  ✿  ABRAHAN-M';
let rendering = 0;

type Card = {
    title: string;
    name: string;
    detail: string;
    avatar?: string;
    metrics: [string, string][];
    mentions?: string[];
    note?: string;
};

export function cardPrefix(): string {
    const value = (global as any).prefix;
    return [value].flat().find(p => typeof p === 'string' && p.length) || '.';
}

export function menuButtons() {
    return [{ text: 'Abrir menú', id: cardPrefix() + 'menu' }];
}

function label(value: string, x: number, y: number, size: number, width: number, fill = '#fff5fb') {
    const chars = [...value.normalize('NFKC').replace(/[\p{C}\p{So}]/gu, '').trim() || 'Yae'];
    const limit = Math.max(28, Math.floor(width / (size * 0.45)));
    const line = chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : chars.join('');
    const units = [...line].reduce((sum, c) => sum + (/[WM@%]/.test(c) ? 1.1 :
        /[il., :]/.test(c) ? 0.36 : c.codePointAt(0)! > 0x2ff ? 1.05 : 0.75), 0);
    const safe = line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `<text x="${x}" y="${y}" fill="${fill}" font-size="${Math.min(size,width/units)}">${safe}</text>`;
}

async function portrait(sock: any, jid: string, sharp: typeof import('sharp').default) {
    const signal = AbortSignal.timeout(2500);
    try {
        const url = await Promise.race([
            sock.profilePictureUrl(jid, 'preview'),
            new Promise((_, reject) => signal.addEventListener('abort', () => reject(), { once: true }))
        ]);
        if (typeof url !== 'string' || !url.startsWith('https://')) return;
        const { data } = await axios.get(url, {
            signal, responseType: 'arraybuffer', maxContentLength: 2_000_000, maxRedirects: 0
        });
        const mask = Buffer.from('<svg width="150" height="150"><circle cx="75" cy="75" r="75" fill="white"/></svg>');
        return await sharp(data, { limitInputPixels: 8_000_000 }).resize(150, 150)
            .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
    } catch { return; }
}

async function render(sock: any, card: Card) {
    const sharp = (await import('sharp')).default;
    const photo = card.avatar && await portrait(sock, card.avatar, sharp);
    const petals = Array.from({ length: 5 }, (_, i) =>
        `<path transform="rotate(${i * 72})" d="M0 0Q-39-26-10-52L0-44 10-52Q39-26 0 0" fill="#ff93cb" stroke="#711349" stroke-width="2"/>`
    ).join('') + '<circle r="9" fill="#fff1bd"/>';
    const grid = card.metrics.map(([key, value], i) => {
        const x = 44 + (i % 2) * 402, y = 338 + Math.floor(i / 2) * 126;
        return `<rect x="${x}" y="${y}" width="387" height="112" rx="23" fill="url(#panel)" stroke="#de629d" stroke-width="1.5"/>
            ${label(key.toUpperCase(), x+24, y+39, 26, 340, '#ffabd5')}
            ${label(value, x+24, y+87, 39, 340)}`;
    }).join('');
    const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" font-family="sans-serif" font-weight="bold">
        <defs>
            <linearGradient id="panel" x2="0.9" y2="1"><stop stop-color="#581536" stop-opacity=".95"/><stop offset="1" stop-color="#170919" stop-opacity=".94"/></linearGradient>
            <linearGradient id="shade">
                <stop offset="0" stop-color="#180615"/>
                <stop offset=".44" stop-color="#280f24"/>
                <stop offset=".54" stop-color="#250e22" stop-opacity=".88"/>
                <stop offset=".7" stop-color="#250e22" stop-opacity="0"/>
            </linearGradient>
            <linearGradient id="base" x2="0" y2="1">
                <stop offset=".67" stop-color="#240720" stop-opacity="0"/>
                <stop offset="1" stop-color="#160515" stop-opacity=".85"/>
            </linearGradient>
        </defs>
        <rect width="1200" height="800" fill="url(#shade)"/>
        <rect width="1200" height="800" fill="url(#base)"/>
        <g transform="translate(68 59) scale(.46)">${petals}</g>
        ${label('YAE   /   V2', 110, 70, 32, 280, '#ff93ca')}
        <path d="M326 58H622" stroke="#bb5080" stroke-width="2"/>
        ${label(card.title.toUpperCase(), 44, 137, 52, 680)}
        <circle cx="128" cy="235" r="82" fill="url(#panel)" stroke="#ff4e9c" stroke-width="6"/>
        <circle cx="128" cy="235" r="77" fill="none" stroke="#ffdef3" stroke-width="3"/>
        <g transform="translate(128 235)">${petals}</g>
        ${label(card.name, 242, 228, 46, 463)}
        ${label(card.detail, 242, 277, 31, 458, '#ffafd6')}
        ${grid}
        <path d="M48 749H175M655 749H791" stroke="#ff89bf" stroke-width="2"/>
        ${label('Yae-Baileys   /   ABRAHAN-M', 201, 759, 29, 435, '#ffc7e1')}
        <text x="1165" y="759" text-anchor="end" font-size="19" fill="#ffe2f0">© COGNOSPHERE</text>
    </svg>`);
    return sharp(background)
        .extract({ left: 0, top: 0, width: 680, height: 800 })
        .extend({ left: 520, background: '#180615' })
        .composite([{ input: overlay }, ...(photo ? [{ input: photo, left: 53, top: 160 }] : [])])
        .jpeg({ quality: 86, mozjpeg: false }).toBuffer();
}

export async function sendYaeCard(sock: any, msg: any, card: Card) {
    const chat = msg.from || msg.chat || msg.key?.remoteJid;
    const buttons = menuButtons();
    const title = '🍓͜ᩧ𑂳ᰍ  ' + card.title.toUpperCase();
    const summary = [card.name, card.detail, ...card.metrics.map(([k,v]) => `${k}: *${v}*`)].join('\n');
    let image: Buffer | undefined;
    if (rendering < 2) {
        rendering++;
        try { image = await render(sock, card); }
        catch (err) { console.warn('[YAE CARD]', (err as Error).message); }
        finally { rendering--; }
    }

    const options = { quoted: msg };
    const mentions = card.mentions || [];
    const text = image ? (card.note || card.detail) : summary;
    if (sock.sendCard) {
        try {
            return await sock.sendCard(chat, { image, title, text, footer, mentions, buttons }, options);
        } catch (err) {
            if (!image && err instanceof AggregateError) throw err;
            image = undefined;
        }
    }
    const actions = buttons[0].id;
    if (image) {
        try {
            return await sock.sendMessage(chat, { image, caption: [title, text, actions].join('\n'), mentions }, options);
        } catch { /* Retry without media. */ }
    }
    return sock.sendMessage(chat, { text: [title, summary, actions, footer].join('\n\n'), mentions }, options);
}
