import './config.ts';
import makeWASocket, {
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    fetchLatestWaWebVersion,
    makeCacheableSignalKeyStore,
    Browsers
} from 'baileys';
import P from 'pino';
import { Boom } from '@hapi/boom';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import readline from 'readline';
import qrcode from 'qrcode';
import { configureTemporaryStorage } from './src/lib/botcontext.ts';
import { makeBaileysSignalRepository } from './src/lib/botcontext.ts';
import { loadDB } from '#db';
import { loadPlugins, watchPlugins } from '#loader';
import { handler, cachedGroupMetadata } from '#handler';
import { restoreSubBots } from './src/lib/subbot.ts';

process.env.npm_config_allow_git = 'root';
process.env.npm_config_allow_remote = 'root';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

configureTemporaryStorage();

const sDir = path.join(__dirname, 'sessions');

let mainReconnectTimer: NodeJS.Timeout | undefined;
let activeMainSocket: any;
let pendingPairingPhone = '';
let pendingLoginMethod: 'qr' | 'code' | undefined;
let subBotsRestored = false;
const pairingCodeRequests = new WeakSet<object>();

const methodCodeQR = process.argv.includes('--qr');
const methodCode = process.argv.includes('--code');

const rosa = '\x1b[38;2;255;182;218m';
const lila = '\x1b[38;2;220;180;255m';
const rosaLila = '\x1b[38;2;220;180;255m';
const subrayado = '\x1b[4m';
const rojo = '\x1b[38;2;255;100;100m';
const reset = '\x1b[0m';

function normalizePhone(input: any) {
    let s = String(input).replace(/\D/g, '');

    if (!s) return '';

    if (s.startsWith('0')) {
        s = s.replace(/^0+/, '');
    }

    if (s.length === 10 && s.startsWith('3')) {
        s = '57' + s;
    }

    if (s.startsWith('52') && !s.startsWith('521') && s.length >= 12) {
        s = '521' + s.slice(2);
    }

    if (s.startsWith('54') && !s.startsWith('549') && s.length >= 11) {
        s = '549' + s.slice(2);
    }

    return s;
}

const askQuestion = async (query: string): Promise<string> => {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    return new Promise((resolve) => {
        rl.question(query, (ans) => {
            rl.close();
            resolve(ans.trim());
        });
    });
};

function scheduleMainReconnect(delay: number) {
    if (mainReconnectTimer) return;

    mainReconnectTimer = setTimeout(() => {
        mainReconnectTimer = undefined;

        startBot().catch((error) => {
            console.error(
                `${rojo}[ ERROR RECONNECT ]${reset}`,
                error
            );

            scheduleMainReconnect(3000);
        });
    }, delay);
}

function cleanupMainSocket(sock: any) {
    if (activeMainSocket !== sock) return;

    activeMainSocket = undefined;

    try {
        sock.ev.removeAllListeners('connection.update');
    } catch {}

    try {
        sock.ev.removeAllListeners('creds.update');
    } catch {}

    try {
        sock.ws?.close();
    } catch {}
}

async function requestMainPairingCode(
    sock: any,
    phone: string
): Promise<void> {
    if (pairingCodeRequests.has(sock)) return;

    pairingCodeRequests.add(sock);

    if (activeMainSocket !== sock || !sock.ws?.isOpen) {
        pairingCodeRequests.delete(sock);
        return;
    }

    try {
        const code = await sock.requestPairingCode(phone, 'YAES-UBOT');

        if (activeMainSocket !== sock || !sock.ws?.isOpen) {
            return;
        }

        console.log(
            `🪷 𝗧𝘂 𝗰𝗼́𝗱𝗶𝗴𝗼 𝗲𝘀 (introdúcelo sin guion): ` +
            `${rosaLila}${subrayado}${code}${reset}`
        );
    } catch (error) {
        if (activeMainSocket !== sock) return;

        console.error(
            `${rojo}[ ERROR ] Falla al generar código de vinculación:${reset}`,
            error
        );
    }
}

async function startBot() {
    try {
        if (mainReconnectTimer) {
            clearTimeout(mainReconnectTimer);
            mainReconnectTimer = undefined;
        }

        await loadDB();
        await loadPlugins();
        watchPlugins();

        if (!subBotsRestored) {
            subBotsRestored = true;
            restoreSubBots(undefined).catch((err) => {
                console.error(
                    `${rojo}[ ERROR ] No se pudieron restaurar los sub-bots:${reset}`,
                    err
                );
            });
        }

        if (!fs.existsSync(sDir)) {
            fs.mkdirSync(sDir, { recursive: true });
        }

        let { state, saveCreds } =
            await useMultiFileAuthState(sDir);

        let version: number[] = [];
        let versionError: unknown;
        let isLatestVersion = false;

        try {
            const liveWebVersion = await fetchLatestWaWebVersion();
            version = liveWebVersion.version;
            versionError = liveWebVersion.error;
            isLatestVersion = liveWebVersion.isLatest;
        } catch (error) {
            versionError = error;
        }

        if (!isLatestVersion) {
            const baileysVersion = await fetchLatestBaileysVersion();
            version = baileysVersion.version;
            const detail = versionError ? ` Detalle: ${String(versionError)}.` : '';

            console.warn(
                `${lila}[ WHATSAPP VERSION ] ` +
                `No pude obtener la revisión web actual; ` +
                `usaré la de Baileys (${version.join('.')}).` +
                `${detail}${reset}`
            );
        } else {
            console.log(
                `${lila}[ WHATSAPP VERSION ] ` +
                `Revisión web actual: ${version.join('.')}${reset}`
            );
        }

        let opcion = '';
        let usarCodigo = false;

        if (!state.creds.registered) {
            if (methodCodeQR) {
                opcion = '1';
                pendingLoginMethod = 'qr';
            } else if (methodCode) {
                opcion = '2';
                usarCodigo = true;
                pendingLoginMethod = 'code';
            } else if (pendingLoginMethod) {
                usarCodigo = pendingLoginMethod === 'code';
                opcion = usarCodigo ? '2' : '1';
            } else {
                console.log(`
${rosa}🍓 𝗪𝗛𝗔𝗧𝗦𝗔𝗣𝗣 𝗟𝗢𝗚𝗜𝗡${reset}
${lila}─────── ❀ ───────${reset}

${rosa}🪷 𝗘𝗹𝗶𝗴𝗲 𝘂𝗻𝗮 𝗼𝗽𝗰𝗶𝗼́𝗻${reset}

${lila}𝟭. 𝗤𝗥
𝟮. 𝗖𝗼́𝗱𝗶𝗴𝗼 𝗱𝗲 𝟴 𝗱𝗶́𝗴𝗶𝘁𝗼𝘀${reset}

${rosa}─────── ❀ ───────${reset}
`);

                opcion = await askQuestion(
                    `${rosa}---> ${reset}`
                );

                usarCodigo = opcion === '2';

                pendingLoginMethod =
                    usarCodigo ? 'code' : 'qr';
            }

            console.log(
                `${lila}[ SESSION ] Se conservarán las credenciales existentes. ` +
                `No se realizará limpieza automática.${reset}`
            );
        }

        const esQR = opcion === '1' || methodCodeQR;

        if (
            usarCodigo &&
            !state.creds.registered &&
            !pendingPairingPhone
        ) {
            console.log(
                `\n${rosa}Por favor, Ingrese el número de WhatsApp.${reset}`
            );

            console.log(
                `${lila}Ejemplo: +50378666265 ` +
                `(incluye el código de país)${reset}\n`
            );

            let input = '';

            do {
                input = await askQuestion(
                    `${rosa}---> ${reset}`
                );

                pendingPairingPhone =
                    normalizePhone(input);

                if (
                    !/^\d{8,15}$/.test(pendingPairingPhone)
                ) {
                    console.log(
                        `${rojo}Ingresa un número válido ` +
                        `con código de país, solo dígitos.${reset}`
                    );
                }
            } while (
                !/^\d{8,15}$/.test(pendingPairingPhone)
            );
        }

        const sock = makeWASocket({
            cachedGroupMetadata: (jid: string) => cachedGroupMetadata(sock, jid),
            logger: P({
                level: 'silent'
            }) as any,

            printQRInTerminal: false,

            version,

            browser: Browsers.macOS('Safari'),

            makeSignalRepository: makeBaileysSignalRepository,

            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(
                    state.keys,
                    P({
                        level: 'silent'
                    }) as any
                )
            },

            markOnlineOnConnect: false,
            emitOwnEvents: false,
            generateHighQualityLinkPreview: false,
            syncFullHistory: false,
            fireInitQueries: false,
            keepAliveIntervalMs: 30000,
            connectTimeoutMs: 60000,
            defaultQueryTimeoutMs: undefined,
            retryRequestDelayMs: 250,

            getMessage: async () => undefined
        });

        activeMainSocket = sock;

        sock.ev.on('creds.update', async () => {
            try {
                await saveCreds();
            } catch (err) {
                console.error(
                    `${rojo}[ ERROR ] Error guardando credenciales:${reset}`,
                    err
                );
            }
        });

        sock.ev.on('connection.update', async (u) => {
            try {
                if (activeMainSocket !== sock) {
                    return;
                }

                const {
                    connection,
                    lastDisconnect,
                    qr
                } = u;

                if (
                    qr &&
                    usarCodigo &&
                    !state.creds.registered &&
                    pendingPairingPhone
                ) {
                    void requestMainPairingCode(
                        sock,
                        pendingPairingPhone
                    );
                } else if (qr && esQR) {
                    try {
                        const qrTerminal =
                            await qrcode.toString(qr, {
                                type: 'terminal',
                                small: true
                            });

                        console.log(
                            `\n${rosa}[ QR ] ESCANEA EL SIGUIENTE CÓDIGO QR:${reset}\n`
                        );

                        console.log(qrTerminal);
                    } catch (err) {
                        console.error(
                            `${rojo}[ ERROR ] Error al renderizar el código QR:${reset}`,
                            err
                        );
                    }
                }

                if (connection === 'open') {
                    pendingPairingPhone = '';
                    pendingLoginMethod = undefined;

                    const userName =
                        sock.user?.name || 'desconocido';

                    console.log(
                        `\n${lila}✿ Conectado con éxito al (${userName}) ✰${reset}\n`
                    );

                    return;
                }

                if (connection !== 'close') {
                    return;
                }

                const statusCode =
                    new Boom(
                        lastDisconnect?.error
                    ).output.statusCode;

                const errorMessage = String(
                    lastDisconnect?.error?.message ||
                    'Sin detalle'
                );

                console.log(
                    `${lila}[ SESSION DEBUG ]${reset}`,
                    {
                        statusCode,
                        errorName:
                            lastDisconnect?.error?.name,
                        message: errorMessage.slice(0, 300),
                        registered:
                            state.creds.registered,
                        socketAbierto:
                            Boolean(sock.ws?.isOpen)
                    }
                );

                cleanupMainSocket(sock);

                if (
                    pendingLoginMethod === 'code' &&
                    !state.creds.registered
                ) {
                    state.creds.me = undefined;
                    state.creds.pairingCode = undefined;

                    try {
                        await saveCreds();
                    } catch (error) {
                        console.error(
                            `${rojo}[ ERROR ] No se pudo guardar el estado de vinculación:${reset}`,
                            error
                        );
                    }
                }

                if (
                    statusCode ===
                    DisconnectReason.loggedOut
                ) {
                    console.error(
                        `${rojo}[ SESSION ] WhatsApp reportó cierre de sesión (401).${reset}`
                    );

                    console.error(
                        `${rosa}[ SESSION ] Las credenciales locales se conservarán.${reset}`
                    );

                    console.error(
                        `${lila}[ SESSION ] Reconexión automática detenida. ` +
                        `Revisa los dispositivos vinculados antes de volver a iniciar.${reset}`
                    );

                    pendingPairingPhone = '';
                    pendingLoginMethod = undefined;

                    return;
                }

                if (statusCode === 405) {
                    console.error(
                        `${rojo}[ CONEXIÓN ] WhatsApp rechazó el inicio de sesión (405).${reset}`
                    );

                    console.error(
                        `${lila}[ CONEXIÓN ] Se conservará la sesión. ` +
                        `Reconexión detenida para evitar un bucle.${reset}`
                    );

                    pendingPairingPhone = '';
                    pendingLoginMethod = undefined;

                    return;
                }

                if (
                    statusCode ===
                    DisconnectReason.restartRequired
                ) {
                    console.log(
                        `${lila}[ RECONNECT ] Reiniciando socket por actualización de sesión...${reset}`
                    );

                    scheduleMainReconnect(2000);

                    return;
                }

                const delay =
                    pendingLoginMethod === 'code' &&
                    statusCode === 428
                        ? 15000
                        : 3000;

                console.log(
                    `${lila}[ CONEXION ] Desconectado ` +
                    `(Status ${statusCode}). Reintentando...${reset}`
                );

                scheduleMainReconnect(delay);
            } catch (err) {
                console.error(
                    `${rojo}[ ERROR CONNECTION.UPDATE ]${reset}`,
                    err
                );
            }
        });

        try {
            await handler(sock);
        } catch (err) {
            console.error(
                `\n${rojo}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${reset}`
            );

            console.error(
                `${rojo}[ ERROR HANDLER ] El handler produjo un error:${reset}`
            );

            console.error(err);

            console.error(
                `${rojo}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${reset}\n`
            );
        }
    } catch (err) {
        console.error(
            `\n${rojo}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${reset}`
        );

        console.error(
            `${rojo}[ ERROR STARTBOT ] Error iniciando el bot:${reset}`
        );

        console.error(err);

        console.error(
            `${rojo}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${reset}\n`
        );

        throw err;
    }
}

const originalStdoutWrite =
    process.stdout.write.bind(process.stdout);

const originalStderrWrite =
    process.stderr.write.bind(process.stderr);

const filterNoise = (
    chunk: any,
    encoding?: any,
    callback?: any
) => {
    const str =
        typeof chunk === 'string'
            ? chunk
            : chunk.toString('utf8');

    if (
        str.includes('Closing open session') ||
        str.includes('Closing session') ||
        str.includes('SessionEntry') ||
        str.includes('ephemeralKeyPair') ||
        str.includes('currentRatchet') ||
        str.includes('prekey bundle') ||
        str.includes('chainKey') ||
        str.includes('registrationId') ||
        str.includes('bad-mac') ||
        str.includes('Bad MAC') ||
        str.includes('Failed to decrypt') ||
        str.includes('Session error')
    ) {
        if (typeof callback === 'function') {
            callback();
        }

        return true;
    }

    return originalStdoutWrite(
        chunk,
        encoding,
        callback
    );
};

process.stdout.write = filterNoise as any;

process.stderr.write = (
    chunk: any,
    encoding?: any,
    callback?: any
) => {
    const str =
        typeof chunk === 'string'
            ? chunk
            : chunk.toString('utf8');

    if (
        str.includes('Closing open session') ||
        str.includes('Closing session') ||
        str.includes('SessionEntry') ||
        str.includes('ephemeralKeyPair') ||
        str.includes('currentRatchet') ||
        str.includes('prekey bundle') ||
        str.includes('chainKey') ||
        str.includes('registrationId') ||
        str.includes('bad-mac') ||
        str.includes('Bad MAC') ||
        str.includes('Failed to decrypt') ||
        str.includes('Session error')
    ) {
        if (typeof callback === 'function') {
            callback();
        }

        return true;
    }

    return originalStderrWrite(
        chunk,
        encoding,
        callback
    );
};

process.on('uncaughtException', (err) => {
    console.error(
        `\n${rojo}[ UNCAUGHT EXCEPTION ]${reset}`
    );

    console.error(err);
});

process.on('unhandledRejection', (reason) => {
    console.error(
        `\n${rojo}[ UNHANDLED REJECTION ]${reset}`
    );

    console.error(reason);
});

async function showBanner() {
    try {
        const { default: cfonts } =
            await import('cfonts');

        cfonts.say('YAE MIKU', {
            font: 'simple',
            align: 'center',
            gradient: ['#ffb6da', '#dcb4ff'],
            transitionGradient: true,
            space: false
        });

        cfonts.say('BY ABRAHAN-M', {
            font: 'console',
            align: 'center',
            gradient: ['#dcb4ff', '#ffb6da'],
            space: false
        });

        console.log('');
    } catch {
        console.log(
            `\n${rosa}  YAE MIKU${reset}\n` +
            `${lila}  BY ABRAHAN-M${reset}\n`
        );
    }
}

await showBanner();

startBot().catch((err) => {
    console.error(
        `\n${rojo}[ FATAL ] El bot no pudo iniciar:${reset}`
    );

    console.error(err);
});
