import fs from 'fs';
import path from 'path';
import pino from 'pino';
import makeWASocket, {
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    fetchLatestWaWebVersion,
    makeCacheableSignalKeyStore,
    DisconnectReason,
    Browsers
} from 'baileys';
import qrcode from 'qrcode';
import { handler, cachedGroupMetadata } from '#handler';
import { commandMap } from '#loader';
import { makeBaileysSignalRepository } from './botcontext.ts';
import { initializeSubBotConfig } from './subbot_config.ts';

const subsDir = path.join(process.cwd(), 'subs');
if (!fs.existsSync(subsDir)) fs.mkdirSync(subsDir, { recursive: true });

const logger = pino({ level: 'silent' }) as any;

export interface SubBotConfig {
    phone: string;
    isCode: boolean;
    mainSocket: any;
    mainChat: string;
    mainMsg: any;
}

const activeBots = new Map<string, any>();
const connecting = new Set<string>();
const retries = new Map<string, number>();
const reconnectTimers = new Map<string, NodeJS.Timeout>();
const sessionTokens = new Map<string, symbol>();
const pendingBots = new Map<string, any>();
const connectionTimers = new Map<string, NodeJS.Timeout>();
const pairingCodeRequests = new WeakSet<object>();

let subBotVersionPromise: Promise<number[]> | undefined;

function canNotifyMain(mainSocket: any, mainChat: string): boolean {
    return typeof mainChat === 'string' &&
        mainChat.trim().length > 0 &&
        typeof mainSocket?.sendMessage === 'function';
}

function getPairingChat(mainChat: string, mainMsg: any): string {
    const isPrivate = (jid: unknown): jid is string =>
        typeof jid === 'string' &&
        /@(s\.whatsapp\.net|lid)$/.test(jid);

    if (isPrivate(mainChat)) return mainChat;

    return [
        mainMsg?.sender,
        mainMsg?.key?.participant
    ].find(isPrivate) || '';
}

function clearTimer(
    timers: Map<string, NodeJS.Timeout>,
    phone: string
): void {
    const timer = timers.get(phone);

    if (!timer) return;

    clearTimeout(timer);
    timers.delete(phone);
}

function stopSession(phone: string, token?: symbol): void {
    if (token && sessionTokens.get(phone) !== token) return;

    clearTimer(reconnectTimers, phone);
    clearTimer(connectionTimers, phone);

    const pending = pendingBots.get(phone);
    const active = activeBots.get(phone);

    pendingBots.delete(phone);
    activeBots.delete(phone);
    connecting.delete(phone);
    retries.delete(phone);
    sessionTokens.delete(phone);

    for (const sock of new Set([pending, active].filter(Boolean))) {
        try { sock.ev?.removeAllListeners(); } catch {}
        try { sock.end?.(new Error('Sub-bot session stopped')); } catch {}
        try { sock.ws?.close(); } catch {}
    }
}

export function normalizePhone(input: string): string {
    let s = String(input).replace(/\D/g, '');

    if (!s) return '';

    if (s.startsWith('0')) s = s.replace(/^0+/, '');
    if (s.length === 10 && s.startsWith('3')) s = '57' + s;
    if (s.startsWith('52') && !s.startsWith('521') && s.length >= 12) s = '521' + s.slice(2);
    if (s.startsWith('54') && !s.startsWith('549') && s.length >= 11) s = '549' + s.slice(2);

    return s;
}

function cleanJid(jid: string = ''): string {
    return jid.replace(/:\d+/, '').split('@')[0];
}

async function checkMainChannel(
    sock: any,
    phone: string,
    newLogin: boolean
): Promise<void> {
    const channelJid = String((global as any).rcanal || '').trim();

    if (!channelJid) return;

    if (!channelJid.endsWith('@newsletter')) {
        console.error(`[SUBBOT ${phone} CHANNEL ERROR] JID de canal inválido: ${channelJid}`);
        return;
    }

    if (!newLogin) {
        try {
            const data = await sock.newsletterMetadata('jid', channelJid);
            if (activeBots.get(phone) !== sock) return;
            const viewer = data?.id === channelJid ? data.viewer_metadata : undefined;
            const role = String(viewer?.role || '').toUpperCase();
            if (viewer?.is_subscribed === true || ['OWNER', 'ADMIN', 'SUBSCRIBER'].includes(role)) return;
            if (viewer?.is_subscribed === false || role === 'GUEST') {
                console.warn(`[SUBBOT ${phone} CANAL] WhatsApp indica que la cuenta no sigue ${channelJid}.`);
                return;
            }
        } catch {}
        if (activeBots.get(phone) === sock) {
            console.warn(`[SUBBOT ${phone} CANAL] No se pudo comprobar la suscripción a ${channelJid}.`);
        }
        return;
    }

    if (typeof sock.newsletterFollow !== 'function') {
        console.error(`[SUBBOT ${phone} CHANNEL ERROR] Baileys no tiene newsletterFollow.`);
        return;
    }

    try {
        await sock.newsletterFollow(channelJid);

        console.log(
            `[SUBBOT ${phone}] Siguiendo el canal ${channelJid}`
        );

    } catch (error) {
        console.error(
            `[SUBBOT ${phone} CHANNEL FOLLOW ERROR]`,
            error
        );
    }
}

async function getVersion(): Promise<number[]> {
    if (!subBotVersionPromise) {
        subBotVersionPromise = (async () => {
            let versionError: unknown;

            try {
                const liveVersion = await fetchLatestWaWebVersion();

                if (liveVersion.isLatest) return liveVersion.version;

                versionError = liveVersion.error;

            } catch (error) {
                versionError = error;
            }

            const baileysVersion = await fetchLatestBaileysVersion();

            console.warn(
                `[SUBBOT VERSION] No pude obtener la revision web actual; uso ${baileysVersion.version.join('.')}.`,
                versionError
            );

            return baileysVersion.version;
        })();
    }

    return subBotVersionPromise;
}

async function sendSubBotPairingCode(
    sock: any,
    phone: string,
    mainSocket: any,
    mainChat: string,
    mainMsg: any,
    ensureCurrent: () => boolean
): Promise<void> {
    if (!ensureCurrent() || !sock.ws?.isOpen || !canNotifyMain(mainSocket, mainChat)) return;
    if (pairingCodeRequests.has(sock)) return;

    pairingCodeRequests.add(sock);

    try {
        const code = await sock.requestPairingCode(phone, 'YAES-UBOT');

        if (!ensureCurrent()) return;

        const info = await mainSocket.sendMessage(
            mainChat,
            {
                text:
                    `🪷 *𝗦𝗨𝗕-𝗕𝗢𝗧 • 𝗖𝗢́𝗗𝗜𝗚𝗢*\n` +
                    `─────── ❀ ───────\n\n` +
                    `🍓 Abre WhatsApp en el número *${phone}*\n` +
                    `> 1. Toca los *3 puntos*\n` +
                    `> 2. *Dispositivos vinculados*\n` +
                    `> 3. *Vincular con el número de teléfono*\n` +
                    `> 4. Ingresa este código tal como aparece 👇\n\n` +
                    `⏳ Expira en 1 minuto`
            },
            { quoted: mainMsg }
        );

        const codeMsg = await mainSocket.sendMessage(
            mainChat,
            { text: code },
            { quoted: mainMsg }
        );

        deleteLater(mainSocket, mainChat, info?.key);
        deleteLater(mainSocket, mainChat, codeMsg?.key);

    } catch (error) {
        console.error('[SUBBOT CODE ERROR]', error);

        if (!ensureCurrent()) return;

        stopSession(phone);

        mainSocket.sendMessage(
            mainChat,
            {
                text: '⚠️ No se pudo generar el código de emparejamiento. Vuelve a ejecutar .code e inténtalo otra vez.'
            },
            { quoted: mainMsg }
        ).catch((sendError: unknown) => {
            console.error('[SUBBOT CODE NOTICE ERROR]', sendError);
        });
    }
}

function deleteLater(
    sock: any,
    chat: string,
    key: any,
    ms = 60000
) {
    if (!key) return;

    setTimeout(() => {
        sock.sendMessage(chat, { delete: key }).catch(() => {});
    }, ms);
}

export async function startSubBot(
    config: SubBotConfig
): Promise<void> {
    const { isCode, mainSocket, mainChat, mainMsg } = config;
    const phone = normalizePhone(config.phone);

    if (!phone) throw new Error('No se pudo obtener tu número.');

    const pairingChat = isCode
        ? mainChat
        : getPairingChat(mainChat, mainMsg);

    const pairingQuote = pairingChat === mainChat
        ? mainMsg
        : undefined;

    if (mainChat && !pairingChat) {
        throw new Error('No se pudo identificar el chat del solicitante.');
    }

    const active = activeBots.get(phone);

    if (active && active.ws?.isOpen === false) {
        stopSession(phone);
    }

    if (activeBots.has(phone) || connecting.has(phone)) {
        throw new Error(
            'Ya tienes un sub-bot activo o en proceso de vinculación.'
        );
    }

    const token = Symbol(phone);

    sessionTokens.set(phone, token);
    connecting.add(phone);

    const sessionPath = path.join(subsDir, phone);
    let newLogin = false;

    const sentKeys: any[] = [];
    const ensureCurrent = () => sessionTokens.get(phone) === token;

    const failSession = (error: unknown) => {
        if (!ensureCurrent()) return;

        console.error(`[SUBBOT ${phone} CONNECTION ERROR]`, error);

        stopSession(phone, token);

        if (!canNotifyMain(mainSocket, mainChat)) return;

        mainSocket.sendMessage(
            mainChat,
            {
                text: '⚠️ La conexión del sub-bot falló. Ejecuta el comando de vinculación nuevamente.'
            },
            { quoted: mainMsg }
        ).catch(() => {});
    };

    const connect = async (): Promise<void> => {
        if (!ensureCurrent()) return;

        const { state, saveCreds } =
            await useMultiFileAuthState(sessionPath);

        const version = await getVersion();

        if (!ensureCurrent()) return;

        const sock: any = makeWASocket({
            cachedGroupMetadata: (jid: string) => cachedGroupMetadata(sock, jid),
            version,
            logger,
            browser: Browsers.macOS('Safari'),
            makeSignalRepository: makeBaileysSignalRepository,
            printQRInTerminal: false,
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(
                    state.keys,
                    logger
                )
            },
            markOnlineOnConnect: false,
            syncFullHistory: false,
            fireInitQueries: false,
            ...(state.creds.registered ? { autoFollowNewsletterOnConnect: false } : {}),
            generateHighQualityLinkPreview: false,
            getMessage: async () => undefined
        });

        if (!ensureCurrent()) {
            try { sock.end?.(new Error('Stale sub-bot connection')); } catch {}
            try { sock.ws?.close(); } catch {}
            return;
        }

        pendingBots.set(phone, sock);
        sock.subbotPhone = phone;

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update: any) => {
            if (
                !ensureCurrent() ||
                (
                    pendingBots.get(phone) !== sock &&
                    activeBots.get(phone) !== sock
                )
            ) return;

            const { connection, lastDisconnect, qr } = update;
            if (update.isNewLogin && mainChat) newLogin = true;

            if (qr && isCode && !state.creds.registered) {
                void sendSubBotPairingCode(
                    sock,
                    phone,
                    mainSocket,
                    pairingChat,
                    pairingQuote,
                    ensureCurrent
                );

            } else if (qr && !isCode) {
                if (canNotifyMain(mainSocket, pairingChat)) {
                    try {
                        const buffer = await qrcode.toBuffer(
                            qr,
                            { scale: 8 }
                        );

                        const qrMsg = await mainSocket.sendMessage(
                            pairingChat,
                            {
                                image: buffer,
                                caption:
                                    `🪷 *𝗦𝗨𝗕-𝗕𝗢𝗧 • 𝗤𝗥*\n` +
                                    `─────── ❀ ───────\n\n` +
                                    `🍓 Escanea este QR desde *Dispositivos vinculados*\n` +
                                    `⏳ Expira en 1 minuto`
                            },
                            { quoted: pairingQuote }
                        );

                        sentKeys.push(qrMsg?.key);

                        deleteLater(
                            mainSocket,
                            pairingChat,
                            qrMsg?.key,
                            45000
                        );

                    } catch (e) {
                        console.error('[SUBBOT QR ERROR]', e);
                    }
                }
            }

            if (connection === 'open') {
                if (activeBots.get(phone) === sock) return;
                clearTimer(reconnectTimers, phone);
                clearTimer(connectionTimers, phone);

                connecting.delete(phone);
                retries.delete(phone);
                pendingBots.delete(phone);

                activeBots.set(phone, sock);

                console.log(
                    `[SUB-BOT] Conectado: ${cleanJid(sock.user?.id)}`
                );

                void checkMainChannel(sock, phone, newLogin);
                newLogin = false;

                try {
                    const ownerJid =
                        mainMsg?.key?.participant ||
                        mainMsg?.sender ||
                        mainMsg?.from ||
                        '';

                    initializeSubBotConfig(phone, ownerJid);

                } catch (error) {
                    console.error('[SUBBOT CONFIG ERROR]', error);
                }

                if (canNotifyMain(mainSocket, mainChat)) {
                    mainSocket.sendMessage(
                        mainChat,
                        {
                            text:
                                `✅ *SUB-BOT CONECTADO*\n\n` +
                                `🪷 Número: *${cleanJid(sock.user?.id)}*\n` +
                                `📌 Ya quedó vinculado.`
                        },
                        { quoted: mainMsg }
                    ).catch(() => {});
                }
            }

            if (connection === 'close') {
                const code =
                    (lastDisconnect?.error as any)?.output?.statusCode;

                if (activeBots.get(phone) === sock) {
                    activeBots.delete(phone);
                }

                if (pendingBots.get(phone) === sock) {
                    pendingBots.delete(phone);
                }

                if (!isCode || state.creds.registered) {
                    clearTimer(connectionTimers, phone);
                }

                if (isCode && !state.creds.registered) {
                    state.creds.me = undefined;
                    state.creds.pairingCode = undefined;

                    try {
                        await saveCreds();

                    } catch (error) {
                        console.error(
                            `[SUBBOT ${phone} AUTH CLEANUP]`,
                            error
                        );
                    }
                }

                if (code === DisconnectReason.loggedOut) {
                    stopSession(phone, token);

                    try {
                        fs.rmSync(sessionPath, {
                            recursive: true,
                            force: true
                        });
                    } catch {}

                    return;
                }

                connecting.add(phone);

                const n = (retries.get(phone) || 0) + 1;

                retries.set(phone, n);

                if (n > 8) {
                    stopSession(phone, token);
                    return;
                }

                if (reconnectTimers.has(phone)) return;

                try { sock.ev.removeAllListeners(); } catch {}
                try { sock.ws?.close(); } catch {}

                const timer = setTimeout(() => {
                    reconnectTimers.delete(phone);

                    connect().catch(failSession);
                }, 2000);

                reconnectTimers.set(phone, timer);
            }
        });

        await handler(sock);

        if (!connectionTimers.has(phone)) {
            const timeout = setTimeout(() => {
                if (!ensureCurrent() || activeBots.has(phone)) return;

                if (canNotifyMain(mainSocket, mainChat)) {
                    mainSocket.sendMessage(
                        mainChat,
                        {
                            text: '⌛ Se agotó el tiempo para vincular el sub-bot. Vuelve a ejecutar el comando.'
                        },
                        { quoted: mainMsg }
                    ).catch(() => {});
                }

                stopSession(phone, token);

            }, 120000);

            connectionTimers.set(phone, timeout);
        }
    };

    try {
        fs.mkdirSync(sessionPath, { recursive: true });

        await connect();

    } catch (error) {
        stopSession(phone, token);
        throw error;
    }
}

export async function restoreSubBots(
    mainSocket: any = undefined
): Promise<void> {
    if (!fs.existsSync(subsDir)) return;

    for (const phone of fs.readdirSync(subsDir)) {
        const dir = path.join(subsDir, phone);

        if (!fs.statSync(dir).isDirectory()) continue;

        const credentialsFile = path.join(dir, 'creds.json');

        if (!fs.existsSync(credentialsFile)) continue;

        try {
            const credentials = JSON.parse(
                fs.readFileSync(credentialsFile, 'utf8')
            );

            if (credentials.registered !== true) {
                fs.rmSync(dir, {
                    recursive: true,
                    force: true
                });

                console.log(
                    `[SUBBOT STALE SESSION] Se eliminó la sesión sin vincular: ${phone}`
                );

                continue;
            }

        } catch (error) {
            console.error(
                `[SUBBOT SESSION CHECK] No se pudieron validar las credenciales de ${phone}:`,
                error
            );

            continue;
        }

        if (activeBots.has(phone) || connecting.has(phone)) continue;

        try {
            await startSubBot({
                phone,
                isCode: false,
                mainSocket,
                mainChat: '',
                mainMsg: undefined
            });

            console.log(`[SUBBOT RESTORED] ${phone}`);

        } catch (e) {
            console.error('[SUBBOT RESTORE]', phone, e);
        }
    }
}

export function getActiveBots(): Map<string, any> {
    return activeBots;
}

export function listActiveBots(): string[] {
    return Array.from(activeBots.keys());
}

export function removeSubBot(phone: string) {
    const p = normalizePhone(phone);
    stopSession(p);
}
