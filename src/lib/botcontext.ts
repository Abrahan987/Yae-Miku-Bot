import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import PQueue from 'p-queue';
import { makeLibSignalRepository } from 'baileys/lib/Signal/libsignal.js';
import { getPrimary, setPrimary } from './database.ts';
import { getSubBotName } from './subbot_config.ts';

const storage = new AsyncLocalStorage<any>();
const mediaSendStorage = new AsyncLocalStorage<boolean>();
const mediaSendQueue = new PQueue({ concurrency: 1 });
const MAX_QUEUED_MEDIA_SENDS = 12;
let mainSocket: any = null;
const activeBotSockets = new Set<any>();

export function configureTemporaryStorage(): string {
    const directory = path.join(process.cwd(), '.yae-tmp');
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.chmodSync(directory, 0o700);
    process.env.TMPDIR = directory;
    process.env.TMP = directory;
    process.env.TEMP = directory;

    for (const name of fs.readdirSync(directory)) {
        const playDirectory = name.match(/^yae-play-(\d+)-[\w-]+$/);
        const stickerDirectory = name.match(/^yae-miku-stickers-(\d+)-[\w-]+$/);
        const legacyStickerDirectory = name === 'yae-miku-stickers';
        const isYaeDirectory = Boolean(playDirectory || stickerDirectory || legacyStickerDirectory);
        const isBaileysTempFile = /^(?:image|video|audio|sticker|document|img)3EB0[A-F0-9]{18}(?:-(?:enc|original)|\.jpg)?$/i.test(name);
        const isVectorinkDirectory = name === 'vectorink';
        if (!isYaeDirectory && !isBaileysTempFile && !isVectorinkDirectory) continue;

        try {
            const target = path.join(directory, name);
            if (isVectorinkDirectory) {
                for (const fileName of fs.readdirSync(target)) {
                    if (!/^vi_(?:in_\d+_[a-f0-9]+\.webp|out_\d+_[a-f0-9]+\.png)$/i.test(fileName)) continue;
                    const filePath = path.join(target, fileName);
                    if (Date.now() - fs.statSync(filePath).mtimeMs > 60 * 60 * 1000) fs.rmSync(filePath, { force: true });
                }
                continue;
            }

            const processMatch = playDirectory || stickerDirectory;
            if (processMatch) {
                try {
                    process.kill(Number(processMatch[1]), 0);
                    continue;
                } catch (error: any) {
                    if (error?.code === 'EPERM') continue;
                    if (error?.code !== 'ESRCH') throw error;
                }
            }
            if (Date.now() - fs.statSync(target).mtimeMs <= 60 * 60 * 1000) continue;
            fs.rmSync(target, { recursive: isYaeDirectory, force: true });
        } catch (error) {
            console.warn('[TEMP STORAGE CLEANUP]:', name, error);
        }
    }

    return directory;
}

export function setMainSocket(sock: any): void {
    mainSocket = sock;
}

export function getMainSocket(): any {
    return mainSocket;
}

export function trackBotConnection(sock: any, connection: string | undefined): void {
    if (connection === 'open') activeBotSockets.add(sock);
    if (connection === 'close') activeBotSockets.delete(sock);
}

export function getActiveBotSockets(): any[] {
    return [...activeBotSockets].filter((sock) => sock?.ws?.isOpen !== false && sock?.user?.id);
}

export function getActiveBotSocket(botNumber: string): any | undefined {
    const normalize = (value: unknown) => {
        let number = String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
        if (number.startsWith('521')) number = `52${number.slice(3)}`;
        return number;
    };
    const target = normalize(botNumber);
    if (!target) return undefined;
    return getActiveBotSockets().find((sock) =>
        [sock?.user?.id, sock?.user?.lid, sock?.subbotPhone].some((id) => normalize(id) === target)
    );
}

export function makeBaileysSignalRepository(
    auth: any,
    logger: any,
    pnToLidFunc: any,
    getUSyncDevices: any
): any {
    return makeLibSignalRepository(auth, logger, pnToLidFunc, getUSyncDevices, {
        engine: 'js'
    });
}

export function findActivePrimarySocket(botNumber: string): any | undefined {
    return getActiveBotSocket(botNumber);
}

export function handoffPrimaryIfInactive(groupJid: string, nextBot: any): string {
    const currentPrimary = getPrimary(groupJid);
    if (!currentPrimary) return '';

    if (getActiveBotSocket(currentPrimary)) return '';

    let nextNumber = String(nextBot?.user?.id || nextBot?.subbotPhone || '')
        .split('@')[0].split(':')[0].replace(/\D/g, '');
    if (nextNumber.startsWith('521')) nextNumber = `52${nextNumber.slice(3)}`;
    if (!nextNumber || !getActiveBotSockets().includes(nextBot)) return '';

    setPrimary(groupJid, nextNumber);
    console.log(`[PRIMARY HANDOFF] ${groupJid}: ${currentPrimary} -> ${nextNumber}`);
    return nextNumber;
}

export function runWithBot<T>(sock: any, fn: () => T): T {
    return storage.run(sock, fn);
}

function isMediaContent(content: any): boolean {
    if (!content || typeof content !== 'object') return false;
    return [
        'image',
        'video',
        'audio',
        'sticker',
        'document',
        'product',
        'documentWithCaptionMessage'
    ].some((key) => key in content);
}

export function withMediaSendLimit<T>(sock: any, operation: () => T | Promise<T>): Promise<T> {
    if (mediaSendStorage.getStore()) {
        return Promise.resolve(runWithBot(sock, operation));
    }
    if (mediaSendQueue.size + mediaSendQueue.pending >= MAX_QUEUED_MEDIA_SENDS) {
        const error: any = new Error('Estoy enviando otros archivos. Inténtalo de nuevo en un momento.');
        error.code = 'YAE_MEDIA_QUEUE_FULL';
        return Promise.reject(error);
    }

    return mediaSendQueue.add(() =>
        mediaSendStorage.run(true, () => runWithBot(sock, operation))
    ) as Promise<T>;
}

export function installMediaSendLimit(sock: any): void {
    const socket = sock as any;
    if (socket.__yaeMediaSendLimitInstalled) return;
    socket.__yaeMediaSendLimitInstalled = true;

    if (typeof socket.sendMessage === 'function') {
        const sendMessage = socket.sendMessage.bind(socket);
        socket.sendMessage = (jid: string, content: any, ...args: any[]) => {
            if (!isMediaContent(content)) return sendMessage(jid, content, ...args);
            return withMediaSendLimit(socket, () => sendMessage(jid, content, ...args));
        };
    }

    if (typeof socket.waUploadToServer === 'function') {
        const upload = socket.waUploadToServer.bind(socket);
        socket.waUploadToServer = (...args: any[]) => {
            if (mediaSendStorage.getStore()) return upload(...args);
            return withMediaSendLimit(socket, () => upload(...args));
        };
    }
}

export function installBotIdentity(): void {
    const g = globalThis as any;
    let base = g.namebot;

    Object.defineProperty(g, 'namebot', {
        configurable: true,
        enumerable: true,
        get() {
            const phone = storage.getStore()?.subbotPhone;
            if (phone) {
                try {
                    const custom = getSubBotName(phone);
                    if (custom) return custom;
                } catch {}
            }
            return base;
        },
        set(value) {
            base = value;
        }
    });
}
