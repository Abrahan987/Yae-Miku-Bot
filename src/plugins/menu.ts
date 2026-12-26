import {
    proto,
    type BinaryNode,
    isJidGroup,
    generateWAMessageFromContent,
    prepareWAMessageMedia
} from 'baileys';

import {
    resolveBotName,
    resolveBotBanner
} from '../lib/subbot_config.ts';

export const command = ['menu', 'help', 'comandos'];
export const category = 'info';
export const description = 'Muestra el menú de comandos.';
export const needsGroupMetadata = false;

type MenuItem = {
    commands: string[];
    description: string;
};

type MenuCategory = {
    key: string;
    title: string;
    emoji: string;
    aliases: string[];
    items: MenuItem[];
};

const categoryConfig = [
    {
        key: 'info',
        title: 'INFORMACIÓN',
        emoji: '🪷',
        aliases: ['info', 'informacion', 'main', 'principal']
    },
    {
        key: 'descargas',
        title: 'DESCARGAS',
        emoji: '🍥',
        aliases: ['descargas', 'descarga', 'download', 'downloads']
    },
    {
        key: 'grupos',
        title: 'GRUPOS',
        emoji: '🍓',
        aliases: ['grupos', 'grupo', 'group', 'groups']
    },
    {
        key: 'admin',
        title: 'ADMIN',
        emoji: '🛡️',
        aliases: ['admin', 'administracion']
    },
    {
        key: 'stickers',
        title: 'STICKERS',
        emoji: '🎀',
        aliases: ['stickers', 'sticker']
    },
    {
        key: 'herramientas',
        title: 'HERRAMIENTAS',
        emoji: '🧰',
        aliases: ['herramientas', 'tools', 'utilidades', 'utils']
    },
    {
        key: 'economia',
        title: 'ECONOMÍA',
        emoji: '💰',
        aliases: ['economia', 'economy']
    },
    {
        key: 'gacha',
        title: 'GACHA Y ANIME',
        emoji: '🌸',
        aliases: ['gacha', 'anime']
    },
    {
        key: 'nsfw',
        title: 'NSFW',
        emoji: '🔞',
        aliases: ['nsfw']
    },
    {
        key: 'diversion',
        title: 'DIVERSIÓN',
        emoji: '🎮',
        aliases: ['diversion', 'fun', 'juegos']
    },
    {
        key: 'subbots',
        title: 'SUBBOTS',
        emoji: '🤖',
        aliases: ['socket', 'subbot', 'subbots']
    },
    {
        key: 'owner',
        title: 'OWNER',
        emoji: '👑',
        aliases: ['owner', 'propietario', 'creador']
    },
    {
        key: 'otros',
        title: 'OTROS',
        emoji: '🌷',
        aliases: ['otros', 'misc', 'other']
    }
];

const normalize = (value: string): string =>
    String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

function getPrefix(): string {
    const prefixes = (global as any).prefix;

    if (Array.isArray(prefixes)) {
        return prefixes.find(
            (value: unknown) =>
                typeof value === 'string' && value.length > 0
        ) || '.';
    }

    return typeof prefixes === 'string' && prefixes
        ? prefixes
        : '.';
}

function getCategories(pluginData: any): MenuCategory[] {
    const categories = new Map<string, MenuCategory>();

    for (const config of categoryConfig) {
        categories.set(config.key, {
            ...config,
            items: []
        });
    }

    if (!pluginData || typeof pluginData.values !== 'function') {
        return [];
    }

    for (const data of pluginData.values()) {
        const rawCategory = normalize(
            data.category || 'otros'
        );

        const config = categoryConfig.find(item =>
            item.aliases.includes(rawCategory)
        );

        const key = config?.key || 'otros';
        const current = categories.get(key);

        if (!current) continue;

        const commands = Array.isArray(data.commands)
            ? data.commands
                .filter(Boolean)
                .map((value: unknown) =>
                    String(value).toLowerCase()
                )
            : [];

        if (!commands.length) continue;

        const exists = current.items.some(item =>
            item.commands.some(cmd =>
                commands.includes(cmd)
            )
        );

        if (exists) continue;

        current.items.push({
            commands,
            description: String(
                data.description || 'Sin descripción'
            )
        });
    }

    return Array.from(categories.values()).filter(
        item => item.items.length > 0
    );
}

const bold = (text: string) =>
    Array.from(text).map(c => /[A-Z]/.test(c) ? String.fromCodePoint(0x1d5d4 + c.charCodeAt(0) - 65) : c).join('')

function buildMenu(
    categories: MenuCategory[],
    botName: string,
    prefix: string,
    user: string,
    detailed: boolean
): string {
    const blocks = categories.map(category => {
        const lines = category.items.flatMap(item => {
            if (detailed) return [`┆ ୨୧ *${item.commands.map(c => prefix + c).join(' • ')}*\n┆    ${item.description}`]
            // Un solo plugin de stickers trae varios comandos distintos: se muestran todos
            const names = category.key === 'stickers' ? item.commands : item.commands.slice(0, 1)
            return names.map(c => `┆ ୨୧ ${prefix}${c}`)
        })

        return `╭𓂃 ${category.emoji} ${bold(category.title.normalize('NFD'))}\n${lines.join('\n')}\n╰──── ⊹ ࣪ ˖`
    })

    const help = detailed
        ? `𖥔 Vuelve con *${prefix}menu*`
        : `𖥔 Detalles: *${prefix}menu stickers*`

    return `  𓈒  ࣪  🍓  ֹ  ୨୧  ֹ  🍓  ࣪  𓈒
      ${botName.toUpperCase()}˙ᰨᰍ
  ︶꒷︶꒷꒦꒷︶꒷︶

  𖥔 𝗛𝗼𝗹𝗮, ${user} 𝜗𝜚
  ${help}

${blocks.join('\n\n')}`
}

async function withBanner<T>(
    sock: any,
    send: (banner: NonNullable<ReturnType<typeof resolveBotBanner>>) => Promise<T>
): Promise<{ result: T } | null> {
    const banner = resolveBotBanner(sock);
    if (banner) {
        try {
            return { result: await send(banner) };
        } catch (error: any) {
            console.warn('[MENU BANNER ERROR]', error?.code || 'No disponible');
            if (error?.code === 'ENOSPC' || ('image' in banner && !Buffer.isBuffer(banner.image)
                && banner.image.url === global.icono)) return null;
        }
    }
    if (global.icono) {
        try {
            return { result: await send({ image: { url: global.icono } }) };
        } catch {
            console.warn('[MENU DEFAULT BANNER ERROR]');
        }
    }
    return null;
}

async function sendStyledMenu(sock: any, msg: any, remoteJid: string, text: string, contextInfo: any) {
    const sent = await withBanner(sock, banner =>
        sock.sendMessage(remoteJid, { ...banner, caption: text, contextInfo }, { quoted: msg }))
    if (sent) return sent.result

    return sock.sendMessage(remoteJid, { text, contextInfo }, { quoted: msg })
}

export default async function (
    sock: any,
    msg: any,
    extra: any
) {
    const remoteJid = msg.key?.remoteJid || msg.from;

    if (!remoteJid) {
        throw new Error(
            'No se pudo obtener el chat de destino.'
        );
    }

    const botName = resolveBotName(
        sock,
        global.namebot || 'YAE MIKU BOT'
    );

    const categories = getCategories(
        extra?.pluginData
    );

    const contextInfo = {
        forwardingScore: 1,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: global.rcanal,
            newsletterName:
                '𓈒𓂃 𝚈𝚄𝙺𝙺𝙸 & 𝚈𝙰𝙴 𝙱𝙾𝚃 🍓'
        }
    };

    const selection = normalize(
        extra?.args?.[0] || ''
    );

    const prefix = getPrefix();

    const sender: string = msg.sender || msg.key?.participant || remoteJid
    const context = { ...contextInfo, mentionedJid: [sender] }

    const show = (list: MenuCategory[], detailed: boolean) =>
        sendStyledMenu(sock, msg, remoteJid,
            buildMenu(list, botName, prefix, `@${sender.split('@')[0]}`, detailed), context)

    const sendFallback = () => show(categories, false)

    if (!categories.length) {
        return msg.reply(
            '🍥 No hay comandos disponibles en este momento.'
        );
    }

    // .menu muestra todo; .menu <categoría> la detalla; .menu lista abre el botón
    if (selection !== 'lista') {
        const wanted = selection.replace(/^cat_/, '')
        const found = categories.find(item => item.key === wanted || (categoryConfig
            .find(c => c.key === item.key)?.aliases.includes(wanted)))
        return found ? show([found], true) : show(categories, false)
    }

    const rows = categories.map(item => ({
        header: item.emoji,
        title: item.title,
        description:
            `${item.items.length} opciones disponibles`,
        id: `${prefix}menu cat_${item.key}`
    }));

    const sections = [
        {
            title: '🍓 CATEGORÍAS DE YAE',
            rows
        }
    ];

    const preparedMedia = (await withBanner<Awaited<ReturnType<typeof prepareWAMessageMedia>>>(sock, banner =>
        prepareWAMessageMedia(banner, { upload: sock.waUploadToServer })
    ))?.result ?? null;

    const additionalNodes: BinaryNode[] = [
        {
            tag: 'biz',
            attrs: {},
            content: [
                {
                    tag: 'interactive',
                    attrs: {
                        type: 'native_flow',
                        v: '1'
                    },
                    content: [
                        {
                            tag: 'native_flow',
                            attrs: {
                                name: 'mixed',
                                v: '9'
                            }
                        }
                    ]
                }
            ]
        }
    ];

    if (!isJidGroup(remoteJid)) {
        additionalNodes.unshift({
            tag: 'bot',
            attrs: {
                biz_bot: '1'
            }
        });
    }

    const sendInteractive = async (
        media: typeof preparedMedia
    ) => {
        const header =
            proto.Message.InteractiveMessage.Header.create({
                title: botName.toUpperCase(),
                hasMediaAttachment:
                    Boolean(media?.imageMessage || media?.videoMessage),
                imageMessage: media?.imageMessage,
                videoMessage: media?.videoMessage
            });

        const interactiveMessage =
            proto.Message.InteractiveMessage.create({
                header,

                body:
                    proto.Message.InteractiveMessage.Body.create({
                        text: `🍓͜ᩧ𑂳ᰍ  𝗛𝗼𝗹𝗮, 𝗯𝗶𝗲𝗻𝘃𝗲𝗻𝗶𝗱𝗼 𝗮𝗹
𝗺𝗲𝗻𝘂́ 𝗽𝗿𝗶𝗻𝗰𝗶𝗽𝗮𝗹 𝗱𝗲𝗹 𝗯𝗼𝘁.

🪷 Toca *Mostrar comandos* para abrir la lista y seleccionar una categoría.

🍥 Si no aparece el botón, escribe *${prefix}menu*.`
                    }),

                footer:
                    proto.Message.InteractiveMessage.Footer.create({
                        text:
                            '𐴲੭  ˙ 𓂃  🍥  𓂃  ˙'
                    }),

                nativeFlowMessage:
                    proto.Message.InteractiveMessage.NativeFlowMessage.create({
                        messageVersion: 1,
                        messageParamsJson: '{}',
                        buttons: [
                            {
                                name: 'single_select',
                                buttonParamsJson:
                                    JSON.stringify({
                                        title:
                                            'Mostrar comandos',
                                        sections
                                    })
                            }
                        ]
                    }),

                contextInfo
            });

        const message =
            generateWAMessageFromContent(
                remoteJid,
                {
                    viewOnceMessage: {
                        message: {
                            messageContextInfo: {
                                deviceListMetadata: {},
                                deviceListMetadataVersion: 2
                            },
                            interactiveMessage
                        }
                    }
                },
                {
                    userJid: sock.user?.id || '',
                    quoted: msg
                }
            );

        if (
            !message.message ||
            !message.key.id
        ) {
            throw new Error(
                'No se pudo generar el mensaje interactivo.'
            );
        }

        return sock.relayMessage(
            remoteJid,
            message.message,
            {
                messageId: message.key.id,
                additionalNodes
            }
        );
    };

    try {
        return await sendInteractive(
            preparedMedia
        );
    } catch (error) {
        console.error(
            '[MENU INTERACTIVE ERROR]:',
            error
        );

        if (preparedMedia) {
            try {
                return await sendInteractive(
                    null
                );
            } catch (retryError) {
                console.error(
                    '[MENU INTERACTIVE RETRY ERROR]:',
                    retryError
                );
            }
        }
    }

    return sendFallback();
}
