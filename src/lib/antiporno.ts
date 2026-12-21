import axios from 'axios';
import { downloadContentFromMessage } from 'baileys';
import { fileTypeFromBuffer } from 'file-type';
import { LRUCache } from 'lru-cache';
import PQueue from 'p-queue';
import sharp from 'sharp';
import { getSetting, setSetting, isBotMuted, getGroupRestriction } from '#db';
import { createMentions, findParticipant } from '#simple';
import { deco, isOwner } from './perms.ts';

const queue = new PQueue({ concurrency: 2 });
const jobs = new Map<string, AbortController>();
const analyzing = new Set<string>();
const scanned = new LRUCache<string, true>({ max: 2000, ttl: 120_000 });
const maxSize = 10 * 1024 * 1024;
export const minScore = 60;
export const stickerMinScore = 48;
type MediaKind = 'image' | 'sticker' | 'video';

export function isAntipornoEnabled(group: string) {
    return getSetting(`antiporno:${group}`) === '1';
}

export function setAntiporno(group: string, enabled: boolean) {
    setSetting(`antiporno:${group}`, enabled ? '1' : '0');
    if (!enabled) {
        for (const [id, job] of jobs) {
            if (id.startsWith(group + ':')) job.abort();
        }
    }
}

function meetsThreshold(value: unknown, threshold: number): boolean {
    if (typeof value === 'string' && /^\d+(?:[.,]\d+)?\s*%?$/.test(value.trim())) {
        value = Number(value.trim().replace('%', '').replace(',', '.'));
    }
    return typeof value === 'number' && value >= threshold && value <= 100;
}

export function isExplicit(data: any, kind: MediaKind = 'image'): boolean {
    const threshold = kind === 'sticker' ? stickerMinScore : minScore;
    const analysis = data?.analysis;
    if (data?.status !== true || analysis?.is_nsfw !== true || analysis.flag === 'SAFE') return false;
    if (analysis.confidence != null) return meetsThreshold(analysis.confidence, threshold);
    return Array.isArray(data.raw_scores) && data.raw_scores.some((item: any) =>
        (item?.label === 'Porn' || item?.label === 'Hentai') && meetsThreshold(item.score, threshold)
    );
}

async function readMedia(media: any, type: MediaKind, signal: AbortSignal) {
    if (!media.mediaKey || !media.directPath?.startsWith('/') || Number(media.fileLength) > maxSize) return;
    const stream = await downloadContentFromMessage({ ...media, url: undefined }, type, { timeoutMs: 12000 });
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
        size += chunk.length;
        if (signal.aborted || size > maxSize) return;
        chunks.push(chunk);
    }
    if (!size || signal.aborted) return;
    const bytes = Buffer.concat(chunks, size);
    const info = await fileTypeFromBuffer(bytes);
    if (!info) return;
    if (info.mime === 'video/mp4' || info.mime === 'image/gif') {
        return { bytes, mime: info.mime, ext: info.ext };
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(info.mime)) return;
    const preview = await sharp(bytes, { limitInputPixels: 32_000_000 })
        .rotate().resize(640, 640, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 }).toBuffer();
    return { bytes: preview, mime: 'image/jpeg', ext: 'jpg' };
}

async function detect(file: { bytes: Buffer; mime: string; ext: string }, kind: MediaKind, signal: AbortSignal) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file.bytes)], { type: file.mime }), 'media.' + file.ext);
    const { data } = await axios.post('https://api.stellarwa.xyz/nsfw/detect', form, {
        params: { key: global.key, method: 'local', second: 1 },
        signal, timeout: 15000, maxRedirects: 0, maxContentLength: 65536, maxBodyLength: maxSize + 8192
    });
    return isExplicit(data, kind);
}

const admin = (p: any) => p?.admin === 'admin' || p?.admin === 'superadmin';

export function reviewGroupMedia(
    sock: any, msg: any, raw: any, metadata: () => Promise<any>, primary: () => boolean
) {
    const group = msg.from;
    if (!msg.isGroup || raw.key.fromMe || !global.key || !isAntipornoEnabled(group)) return;
    const content = raw.message?.ephemeralMessage?.message || raw.message;
    const media = content?.[msg.type];
    if (!media || media.viewOnce || isOwner(sock, msg, raw)) return;
    const kind = msg.type === 'imageMessage' ? 'image' : msg.type === 'videoMessage' ? 'video' : 'sticker';
    const id = group + ':' + raw.key.id;
    const jobId = id + ':' + sock.user?.id;
    if (jobs.has(jobId) || analyzing.has(id) || scanned.has(id) || jobs.size >= 12) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const allowed = () => !signal.aborted && primary() && isAntipornoEnabled(group)
        && !isBotMuted(sock, group) && !getGroupRestriction(group);
    jobs.set(jobId, controller);

    void queue.add(async () => {
        if (!allowed()) return;
        const participants = (await metadata())?.participants;
        if (!participants || !allowed()) return;
        const bot = findParticipant(participants, sock.user?.id, sock.user?.lid);
        const sender = findParticipant(participants, raw.key.participant, raw.key.participantAlt, raw.key.participantPn, msg.sender);
        if (!admin(bot) || !sender || admin(sender)) return;
        if (analyzing.has(id) || scanned.has(id)) return;
        analyzing.add(id);
        try {
            const file = await readMedia(media, kind, signal);
            if (!file || !allowed()) return;
            const explicit = await detect(file, kind, signal);
            if (!allowed()) return;
            if (!explicit) {
                scanned.set(id, true);
                return;
            }
            await sock.sendMessage(group, { delete: raw.key });
            scanned.set(id, true);
            const tags = createMentions(group, sock, msg, participants);
            const user = raw.key.participant || msg.sender;
            await sock.sendMessage(group, {
                text: deco('𝙰𝙽𝚃𝙸𝙿𝙾𝚁𝙽𝙾', `🪷 ${tags.tag(user)}, eliminé tu mensaje por contenido explícito.`),
                mentions: tags.ids([user])
            });
        } finally {
            analyzing.delete(id);
        }
    }).catch((error: any) => {
        if (!signal.aborted) console.warn('[ANTIPORNO]', error?.response?.status || error?.code || 'Error de revisión');
    }).finally(() => jobs.delete(jobId));
}
