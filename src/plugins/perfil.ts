import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import axios from 'axios';
import { displayUserName } from '../lib/display-name.ts';
import { createMentions, resolveTarget } from '../lib/simple.ts';
import { db, getUser, updateUser, getWarnings } from '../lib/database.ts';
import { getPartner, getMarriageDate, toJid } from '../lib/marry.ts';

export const command = ['perfil', 'profile'];
export const category = 'economia';
export const description = 'Muestra el perfil gráfico del usuario.';
export const admin = false;
export const botAdmin = false;

interface ProfileData {
    name: string;
    number: string;
    numberLabel: string;
    money: string;
    rank: number;
    total: number;
    partner: string;
    days: number | null;
    messages: number;
    warns: number;
    isGroup: boolean;
    avatar: string | null;
}

function normalizeName(value: unknown): string {
    return String(value ?? '')
        .normalize('NFKC')
        .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
        .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F]/g, '')
        .replace(/\s+/g, ' ')
        .trim() || 'Usuario';
}

function escapeXML(value: unknown): string {
    return String(value ?? '')
        .normalize('NFKC')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function truncate(value: string, max: number): string {
    const normalized = normalizeName(value);
    const chars = Array.from(normalized);

    return chars.length > max
        ? chars.slice(0, max - 1).join('') + '…'
        : normalized;
}

function fontSize(text: string, max = 36, min = 18): number {
    return Math.max(
        min,
        Math.min(
            max,
            Math.floor(770 / Math.max(Array.from(text).length, 1))
        )
    );
}

async function createAvatar(
    url: string | null,
    name: string
): Promise<Buffer> {
    const size = 180;

    if (url) {
        try {
            const response = await axios.get(url, {
                responseType: 'arraybuffer',
                timeout: 8000,
                maxContentLength: 5 * 1024 * 1024
            });

            const mask = Buffer.from(`
                <svg width="${size}" height="${size}">
                    <circle cx="90" cy="90" r="90" fill="white"/>
                </svg>
            `);

            const resized = await sharp(Buffer.from(response.data))
                .rotate()
                .resize(size, size, { fit: 'cover' })
                .ensureAlpha()
                .png()
                .toBuffer();

            return sharp(resized)
                .composite([{
                    input: mask,
                    blend: 'dest-in'
                }])
                .png()
                .toBuffer();

        } catch {}
    }

    const initial = escapeXML(
        Array.from(normalizeName(name))[0]?.toUpperCase() || 'Y'
    );

    return sharp(Buffer.from(`
        <svg width="180" height="180"
             xmlns="http://www.w3.org/2000/svg">

            <defs>
                <linearGradient id="avatar" x2="1" y2="1">
                    <stop stop-color="#ec4899"/>
                    <stop offset="1" stop-color="#581c87"/>
                </linearGradient>
            </defs>

            <circle cx="90" cy="90" r="90"
                fill="url(#avatar)"/>

            <text x="90" y="117"
                text-anchor="middle"
                font-family="sans-serif"
                font-size="85"
                font-weight="bold"
                fill="#ffffff">${initial}</text>
        </svg>
    `)).png().toBuffer();
}

async function renderProfile(data: ProfileData): Promise<Buffer> {
    const width = 1200;
    const height = data.isGroup ? 850 : 720;

    const avatar = await createAvatar(data.avatar, data.name);
    const avatarBase64 = avatar.toString('base64');

    const backgroundPath = path.join(
        process.cwd(),
        'assets',
        'yae-profile.jpg'
    );

    let background: Buffer | null = null;

    if (fs.existsSync(backgroundPath)) {
        try {
            background = await sharp(backgroundPath)
                .resize(width, height, { fit: 'cover' })
                .png()
                .toBuffer();
        } catch {}
    }

    const name = escapeXML(truncate(data.name, 30));
    const partner = escapeXML(truncate(data.partner, 32));
    const money = escapeXML(data.money);

    const relationship = data.days === null
        ? 'Sin pareja registrada'
        : `${data.days} día${data.days === 1 ? '' : 's'} de matrimonio`;

    const petals = Array.from({ length: 28 }, (_, i) => {
        const x = (i * 173 + 25) % width;
        const y = (i * 97 + 15) % height;
        const rotation = (i * 43) % 360;

        return `
            <ellipse
                cx="${x}"
                cy="${y}"
                rx="${5 + i % 5}"
                ry="${12 + i % 8}"
                fill="#f9a8d4"
                opacity="${0.08 + (i % 4) * 0.04}"
                transform="rotate(${rotation} ${x} ${y})"
            />
        `;
    }).join('');

    const activity = data.isGroup ? `
        <rect x="44" y="646"
            width="1112" height="122"
            rx="24"
            fill="#1e1323"
            fill-opacity=".90"
            stroke="#b94b87"
            stroke-opacity=".65"/>

        <text x="74" y="683"
            class="label">ACTIVIDAD DEL GRUPO</text>

        <text x="74" y="737"
            class="value">${escapeXML(data.messages.toLocaleString())}</text>

        <text x="270" y="737"
            class="muted">Mensajes</text>

        <line x1="620" y1="676"
            x2="620" y2="741"
            stroke="#78405f"/>

        <text x="658" y="711"
            class="label">ADVERTENCIAS</text>

        <text x="658" y="742"
            font-size="29"
            font-weight="bold"
            fill="${data.warns > 0 ? '#fbbf24' : '#f9a8d4'}">
            ${data.warns}/3
        </text>

        ${Array.from({ length: 3 }, (_, i) => `
            <rect x="${770 + i * 112}" y="724"
                width="100" height="12"
                rx="6"
                fill="${i < data.warns ? '#fb7185' : '#503047'}"/>
        `).join('')}
    ` : '';

    const svg = Buffer.from(`
        <svg xmlns="http://www.w3.org/2000/svg"
             xmlns:xlink="http://www.w3.org/1999/xlink"
             width="${width}" height="${height}"
             viewBox="0 0 ${width} ${height}">

            <defs>
                <linearGradient id="bg" x2="1" y2="1">
                    <stop stop-color="#100a17"/>
                    <stop offset=".55" stop-color="#2a122c"/>
                    <stop offset="1" stop-color="#110b1b"/>
                </linearGradient>

                <linearGradient id="shade">
                    <stop stop-color="#100a17" stop-opacity=".96"/>
                    <stop offset=".55"
                        stop-color="#160d20"
                        stop-opacity=".89"/>
                    <stop offset="1"
                        stop-color="#240d25"
                        stop-opacity=".64"/>
                </linearGradient>

                <linearGradient id="pink" x2="1" y2="1">
                    <stop stop-color="#f9a8d4"/>
                    <stop offset=".5" stop-color="#ec4899"/>
                    <stop offset="1" stop-color="#a855f7"/>
                </linearGradient>

                <radialGradient id="glow">
                    <stop stop-color="#ec4899" stop-opacity=".28"/>
                    <stop offset="1"
                        stop-color="#ec4899"
                        stop-opacity="0"/>
                </radialGradient>

                <style>
                    text {
                        font-family: 'DejaVu Sans', Arial, sans-serif;
                    }

                    .label {
                        fill: #f9a8d4;
                        font-size: 20px;
                        font-weight: bold;
                        letter-spacing: 2px;
                    }

                    .value {
                        fill: #fff1f8;
                        font-size: 34px;
                        font-weight: bold;
                    }

                    .muted {
                        fill: #cdb4ca;
                        font-size: 23px;
                    }
                </style>
            </defs>

            <rect width="1200" height="${height}"
                fill="${background ? 'url(#shade)' : 'url(#bg)'}"/>

            <ellipse cx="1040" cy="160"
                rx="400" ry="370"
                fill="url(#glow)"/>

            ${petals}

            <rect x="12" y="12"
                width="1176" height="${height - 24}"
                rx="34"
                fill="none"
                stroke="url(#pink)"
                stroke-width="2"
                stroke-opacity=".75"/>

            <text x="45" y="76"
                font-size="47"
                font-weight="bold"
                fill="#f9a8d4">YAE</text>

            <text x="166" y="76"
                font-size="25"
                fill="#d8b4d8">PROFILE SYSTEM</text>

            <rect x="902" y="39"
                width="254" height="46"
                rx="23"
                fill="#35162e"
                stroke="#e879b0"/>

            <text x="1029" y="69"
                text-anchor="middle"
                font-size="19"
                font-weight="bold"
                fill="#fbcfe8">YAE-BAILEYS</text>

            <line x1="44" y1="105"
                x2="1156" y2="105"
                stroke="#a94d80"
                stroke-opacity=".65"/>

            <rect x="44" y="128"
                width="1112" height="220"
                rx="27"
                fill="#1e1323"
                fill-opacity=".88"
                stroke="#b94b87"
                stroke-opacity=".70"/>

            <circle cx="170" cy="238" r="103"
                fill="url(#glow)"/>

            <circle cx="170" cy="238" r="96"
                fill="#160b1b"
                stroke="url(#pink)"
                stroke-width="4"/>

            <image x="80" y="148"
                width="180" height="180"
                xlink:href="data:image/png;base64,${avatarBase64}"/>

            <text x="300" y="183"
                class="label">PERFIL DE USUARIO</text>

            <text x="300" y="239"
                fill="#fff1f8"
                font-size="${fontSize(truncate(data.name, 30), 43, 24)}"
                font-weight="bold">${name}</text>

            <text x="300" y="285"
                class="muted">
                ${escapeXML(data.numberLabel)}: ${escapeXML(data.number)}
            </text>

            <rect x="300" y="302"
                width="190" height="27"
                rx="13"
                fill="#6b214d"/>

            <text x="395" y="321"
                text-anchor="middle"
                font-size="14"
                font-weight="bold"
                fill="#fce7f3">USUARIO DE YAE</text>

            <rect x="44" y="370"
                width="710" height="122"
                rx="24"
                fill="#251426"
                fill-opacity=".94"
                stroke="#bb568b"/>

            <text x="74" y="409"
                class="label">SALDO DISPONIBLE</text>

            <text x="74" y="465"
                font-size="${fontSize(data.money, 43, 19)}"
                font-weight="bold"
                fill="#fff1f8">${money}</text>

            <rect x="774" y="370"
                width="382" height="122"
                rx="24"
                fill="#251426"
                fill-opacity=".94"
                stroke="#bb568b"/>

            <text x="804" y="409"
                class="label">RANKING</text>

            <text x="804" y="465"
                class="value">#${data.rank}</text>

            <text x="968" y="465"
                class="muted">/ ${data.total}</text>

            <rect x="44" y="514"
                width="1112" height="110"
                rx="24"
                fill="#251426"
                fill-opacity=".94"
                stroke="#bb568b"/>

            <path d="M105 590
                     C36 548 94 527 105 553
                     C120 527 173 548 105 590Z"
                fill="#ec4899"/>

            <text x="163" y="552"
                class="label">RELACIÓN</text>

            <text x="163" y="595"
                font-size="${fontSize(truncate(data.partner, 32), 29, 18)}"
                font-weight="bold"
                fill="#fff1f8">${partner}</text>

            <text x="1125" y="595"
                text-anchor="end"
                font-size="20"
                fill="#e9b7d3">${escapeXML(relationship)}</text>

            ${activity}

            <line x1="44" y1="${height - 60}"
                x2="1156" y2="${height - 60}"
                stroke="#a94d80"
                stroke-opacity=".6"/>

            <text x="600" y="${height - 31}"
                text-anchor="middle"
                font-size="20"
                letter-spacing="3"
                fill="#f9a8d4">
                YAE-BAILEYS • ABRAHAN-M
            </text>

        </svg>
    `);

    if (background) {
        return sharp(background)
            .composite([{ input: svg }])
            .jpeg({ quality: 92 })
            .toBuffer();
    }

    return sharp(svg)
        .jpeg({ quality: 92 })
        .toBuffer();
}

export default async function (
    sock: any,
    msg: any,
    extra: any
) {
    const chatId = msg.from || msg.chat || extra?.chat;

    try {
        const resolved = await resolveTarget(
            sock,
            msg,
            chatId,
            extra?.participants
        );

        const target = resolved.key || msg.sender;
        const number = target.split('@')[0];
        const user = getUser(target);

        const pushName = target === msg.sender
            ? msg.pushName || ''
            : '';

        if (!user.name && pushName) {
            updateUser(target, {
                name: pushName,
                yen: user.yen,
                banned: user.banned
            });

            user.name = pushName;
        }

        const name = displayUserName(
            target,
            msg,
            sock,
            user.name
        );

        const yen = Number(user.yen || 0);

        const rankRow = db.prepare(
            'SELECT COUNT(*) + 1 AS pos FROM users WHERE yen > ?'
        ).get(yen) as any;

        const totalRow = db.prepare(
            'SELECT COUNT(*) AS total FROM users'
        ).get() as any;

        let messages = 0;
        let warns = 0;

        if (msg.isGroup) {
            const row = db.prepare(
                'SELECT message_count FROM message_stats WHERE groupJid = ? AND userJid = ?'
            ).get(chatId, target) as any;

            messages = row ? Number(row.message_count) : 0;
            warns = getWarnings(chatId, target);
        }

        const scope = createMentions(
            chatId,
            sock,
            msg,
            extra?.participants
        );

        const mentioned: string[] = [target];

        const partner = getPartner(target);

        let partnerName = 'Soltero/a';
        let partnerTag = '*Soltero/a*';
        let days: number | null = null;

        if (partner) {
            const partnerJid = toJid(partner);

            mentioned.push(partnerJid);

            partnerName = displayUserName(
                partnerJid,
                msg,
                sock
            );

            partnerTag = scope.tag(partnerJid);

            const since = getMarriageDate(target);

            days = since
                ? Math.max(
                    0,
                    Math.floor((Date.now() - since) / 86400000)
                )
                : 0;
        }

        const mentions = scope.ids(mentioned);

        let pp: string | null = null;

        try {
            pp = await sock.profilePictureUrl(target, 'image');
        } catch {}

        const rank = Number(rankRow?.pos ?? 1);
        const total = Number(totalRow?.total ?? 1);
        const money = `¥${yen.toLocaleString()}`;

        let image: Buffer | null = null;

        try {
            image = await renderProfile({
                name: normalizeName(name),
                number,
                numberLabel: target.endsWith('@lid')
                    ? 'ID'
                    : 'Número',
                money,
                rank,
                total,
                partner: normalizeName(partnerName),
                days,
                messages,
                warns,
                isGroup: msg.isGroup,
                avatar: pp
            });
        } catch (error) {
            console.error('[PROFILE RENDER ERROR]', error);
        }

        const title = '🍓͜ᩧ𑂳ᰍ  𝗬𝗔𝗘 • 𝗣𝗥𝗢𝗙𝗜𝗟𝗘';

        const caption =
            `ꕤ Usuario: ${scope.tag(target)}\n` +
            `ꕤ Dinero: *${money}*\n` +
            `ꕤ Ranking: *#${rank}/${total}*\n` +
            `ꕤ Pareja: ${partnerTag}` +
            (days !== null
                ? `\nꕤ Casados: *${days} día${days === 1 ? '' : 's'}*`
                : '') +
            (msg.isGroup
                ? `\nꕤ Mensajes: *${messages.toLocaleString()}*\n` +
                  `ꕤ Advertencias: *${warns}/3*`
                : '');

        const configuredPrefix = (global as any).prefix;

        const prefix = Array.isArray(configuredPrefix)
            ? configuredPrefix[0] || '.'
            : typeof configuredPrefix === 'string'
                ? configuredPrefix
                : '.';

        const buttons = [
            {
                text: 'Mi saldo',
                id: `${prefix}balance`
            },
            {
                text: 'Ranking económico',
                id: `${prefix}economyboard`
            },
            {
                text: 'Mi actividad',
                id: `${prefix}einfo`
            }
        ];

        const media = image || (pp ? { url: pp } : null);

        if (typeof sock.sendCard === 'function') {
            try {
                return await sock.sendCard(
                    chatId,
                    {
                        ...(media ? { image: media } : {}),
                        title,
                        text: caption,
                        footer: 'Yae-Baileys • ABRAHAN-M',
                        mentions,
                        buttons
                    },
                    { quoted: msg }
                );
            } catch (error) {
                console.error('[YAE PROFILE CARD ERROR]', error);
            }
        }

        if (media) {
            try {
                return await sock.sendMessage(
                    chatId,
                    {
                        image: media,
                        caption: `${title}\n\n${caption}`,
                        mentions
                    },
                    { quoted: msg }
                );
            } catch {}
        }

        return await sock.sendMessage(
            chatId,
            {
                text: `${title}\n\n${caption}`,
                mentions
            },
            { quoted: msg }
        );

    } catch (error: any) {
        console.error('[PERFIL ERROR]', error);

        return msg.reply(
            '⚠️ Ocurrió un error al obtener el perfil.'
        );
    }
}
