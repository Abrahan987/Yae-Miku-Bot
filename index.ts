import './config.ts';
import makeWASocket, {
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    fetchLatestWaWebVersion,
    makeCacheableSignalKeyStore,
    Browsers
} from '@whiskeysockets/baileys';
import P from 'pino';
import { Boom } from '@hapi/boom';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import readline from 'readline';
import qrcode from 'qrcode';
import { configureTemporaryStorage } from './src/lib/botcontext.ts';
import { loadDB } from '#db';
import { loadPlugins, watchPlugins } from '#loader';
import { handler } from '#handler';
import { restoreSubBots } from './src/lib/subbot.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

configureTemporaryStorage();

const sDir = path.join(__dirname, 'sessions');
let mainReconnectTimer: NodeJS.Timeout | undefined;
let activeMainSocket: any;
let pendingPairingPhone = '';
let pendingLoginMethod: 'qr' | 'code' | undefined;
let forceQrReauthentication = false;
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

const limpiarSesion = () => {
    if (fs.existsSync(sDir)) {
        try {
            fs.rmSync(sDir, { recursive: true, force: true });
        } catch (err) {
            console.error(`${rojo}[ ERROR ] No se pudo limpiar la sesión:${reset}`, err);
        }
    }
};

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

function scheduleMainReconnect(delay: number, clearSession: boolean = false) {
    if (mainReconnectTimer) return;
    if (clearSession) limpiarSesion();
    mainReconnectTimer = setTimeout(() => {
        mainReconnectTimer = undefined;
        startBot().catch((error) => {
            console.error(`${rojo}[ ERROR RECONNECT ]${reset}`, error);
            scheduleMainReconnect(3000);
        });
    }, delay);
}

function cleanupMainSocket(sock: any) {
    if (activeMainSocket !== sock) return;
    activeMainSocket = undefined;
    try { sock.ev.removeAllListeners('connection.update'); } catch {}
    try { sock.ev.removeAllListeners('creds.update'); } catch {}
    try { sock.ws?.close(); } catch {}
}

async function requestMainPairingCode(sock: any, phone: string): Promise<void> {
    if (pairingCodeRequests.has(sock)) return;
    pairingCodeRequests.add(sock);

    if (activeMainSocket !== sock || !sock.ws?.isOpen) {
        pairingCodeRequests.delete(sock);
        return;
    }

    try {
        const code = await sock.requestPairingCode(phone);
        if (activeMainSocket !== sock || !sock.ws?.isOpen) return;
        console.log(`🪷 𝗧𝘂 𝗰𝗼́𝗱𝗶𝗴𝗼 𝗲𝘀 (introdúcelo sin guion): ${rosaLila}${subrayado}${code}${reset}`);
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

        if (!fs.existsSync(sDir)) {
            fs.mkdirSync(sDir, { recursive: true });
        }

        let { state, saveCreds } = await useMultiFileAuthState(sDir);
        const liveWebVersion = await fetchLatestWaWebVersion();
        let version = liveWebVersion.version;
        if (!liveWebVersion.isLatest) {
            const baileysVersion = await fetchLatestBaileysVersion();
            version = baileysVersion.version;
            const versionError = liveWebVersion.error
                ? ` Detalle: ${String(liveWebVersion.error)}.`
                : '';
            console.warn(
                `${lila}[ WHATSAPP VERSION ] No pude obtener la revisión web actual; ` +
                `usaré la de Baileys (${version.join('.')}).${versionError}${reset}`
            );
        } else {
            console.log(`${lila}[ WHATSAPP VERSION ] Revisión web actual: ${version.join('.')}${reset}`);
        }

        let opcion = '';
        let usarCodigo = false;
        const firstLoginAttempt = !pendingLoginMethod;

        if (!state.creds.registered) {
            if (forceQrReauthentication) {
                opcion = '1';
                pendingLoginMethod = 'qr';
            } else if (methodCodeQR) {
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

                opcion = await askQuestion(`${rosa}---> ${reset}`);
                usarCodigo = opcion === '2';
                pendingLoginMethod = usarCodigo ? 'code' : 'qr';
            }

            if (firstLoginAttempt) limpiarSesion();

            fs.mkdirSync(sDir, {
                recursive: true
            });

            const reloadedAuth = await useMultiFileAuthState(sDir);

            state = reloadedAuth.state;
            saveCreds = reloadedAuth.saveCreds;
        }

        const esQR = opcion === '1' || methodCodeQR;

        if (usarCodigo && !state.creds.registered && !pendingPairingPhone) {
            console.log(`\n${rosa}Por favor, Ingrese el número de WhatsApp.${reset}`);
            console.log(`${lila}Ejemplo: +50378666265 (incluye el código de país)${reset}\n`);

            let input = '';
            do {
                input = await askQuestion(`${rosa}---> ${reset}`);
                pendingPairingPhone = normalizePhone(input);
                if (!/^\d{8,15}$/.test(pendingPairingPhone)) {
                    console.log(`${rojo}Ingresa un número válido con código de país, solo dígitos.${reset}`);
                }
            } while (!/^\d{8,15}$/.test(pendingPairingPhone));
        }

        const sock = makeWASocket({
            logger: P({
                level: 'silent'
            }) as any,

            printQRInTerminal: false,

            version,

            browser: Browsers.macOS('Safari'),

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
                const {
                    connection,
                    lastDisconnect,
                    qr
                } = u;

                if (qr && usarCodigo && !state.creds.registered && pendingPairingPhone) {
                    void requestMainPairingCode(sock, pendingPairingPhone);
                } else if (qr && esQR) {
                    try {
                        const qrTerminal = await qrcode.toString(qr, {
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
                    forceQrReauthentication = false;
                    const userName = sock.user?.name || 'desconocido';

                    console.log(
                        `\n${lila}✿ Conectado con éxito al (${userName}) ✰${reset}\n`
                    );

                    restoreSubBots(sock).catch((err) => {
                        console.error(
                            `${rojo}[ ERROR ] No se pudieron restaurar los sub-bots:${reset}`,
                            err
                        );
                    });
                }

                if (connection === 'close') {
                    const statusCode =
                        new Boom(lastDisconnect?.error)?.output?.statusCode;

                    const isStreamError =
                        lastDisconnect?.error?.message?.includes(
                            'Stream Errored'
                        );

                    cleanupMainSocket(sock);

                    if (pendingLoginMethod === 'code' && !state.creds.registered) {
                        state.creds.me = undefined;
                        state.creds.pairingCode = undefined;
                        try {
                            await saveCreds();
                        } catch (error) {
                            console.error(`${rojo}[ ERROR ] No se pudo limpiar el estado de vinculación:${reset}`, error);
                        }
                    }

                    if (statusCode === 405) {
                        const disconnectReason = String(
                            lastDisconnect?.error?.message || 'sin detalle adicional'
                        ).replace(/[\r\n]/g, ' ').slice(0, 300);
                        console.error(
                            `${rojo}[ CONEXIÓN ] WhatsApp rechazó el inicio de sesión (405). ` +
                            `La reconexión se detuvo para evitar un bucle. Detalle: ${disconnectReason}. ` +
                            `Reinicia el bot para intentar con la revisión web actual; si continúa, ` +
                            `el rechazo puede ser temporal o específico de la cuenta.${reset}`
                        );
                        pendingPairingPhone = '';
                        pendingLoginMethod = undefined;
                        return;
                    }

                    if (statusCode === 515 || isStreamError) {
                        console.log(
                            `${lila}[ RECONNECT ] Reiniciando socket por actualización de sesión...${reset}`
                        );
                        scheduleMainReconnect(2000);

                    } else if (statusCode === DisconnectReason.loggedOut) {
                        console.log(
                            `${rosa}[ SESSION ] WhatsApp invalidó o cerró la sesión. ` +
                            `Se borrarán las credenciales locales y se mostrará un QR para volver a vincular.${reset}`
                        );
                        pendingPairingPhone = '';
                        pendingLoginMethod = 'qr';
                        forceQrReauthentication = true;
                        scheduleMainReconnect(2000, true);

                    } else {
                        console.log(
                            `${lila}[ CONEXION ] Desconectado (Status ${statusCode}). Reintentando...${reset}`
                        );
                        scheduleMainReconnect(
                            pendingLoginMethod === 'code' && statusCode === 428 ? 15000 : 3000
                        );
                    }
                }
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

const originalStdoutWrite = process.stdout.write.bind(process.stdout);
const originalStderrWrite = process.stderr.write.bind(process.stderr);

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

    return originalStdoutWrite(chunk, encoding, callback);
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

    return originalStderrWrite(chunk, encoding, callback);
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
        const { default: cfonts } = await import('cfonts');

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
        console.log(`\n${rosa}  YAE MIKU${reset}\n${lila}  BY ABRAHAN-M${reset}\n`);
    }
}

await showBanner();

startBot().catch((err) => {
    console.error(
        `\n${rojo}[ FATAL ] El bot no pudo iniciar:${reset}`
    );

    console.error(err);
});
