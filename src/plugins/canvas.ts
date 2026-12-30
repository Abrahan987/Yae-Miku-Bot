import { canvasEndpoints } from '../lib/canvas-endpoints.ts';

export const command = ['canvas'];
export const category = 'canvas';
export const description = 'Imágenes y tarjetas de canvas.';
export const needsGroupMetadata = false;

export default async function (sock: any, msg: any, extra: any) {
    const input = String(extra.rawArgs || '').trim();
    const split = input.indexOf(' ');
    const name = (split < 0 ? input : input.slice(0, split)).toLowerCase();
    const endpoint = (canvasEndpoints as Record<string, any>)[name];
    const reply = (text: string) => msg.reply(text);
    if (!endpoint) {
        return reply('🪷 *Canvas*\n\n' + Object.entries(canvasEndpoints).map(([key, value]) => `› canvas ${key} — ${value.title}`).join('\n'));
    }
    const params = endpoint.params as Array<{ name: string; type: string; required: boolean; location: string }>;
    const fields = params.filter(p => p.type !== 'File');
    const values = split < 0 ? [] : input.slice(split + 1).split('|').map(value => value.trim());
    if (values.length > fields.length || fields.some((p, i) => p.required && !values[i])) {
        return reply(`🪷 *${endpoint.title}*\n\n› canvas ${name} ${fields.map(p => p.required ? p.name : '[' + p.name + ']').join(' | ')}\n\nResponde a una imagen para adjuntarla. Si hay dos imágenes, envía una respondiendo a la otra.`);
    }
    const key = String((global as any).canvasKey || '').trim();
    if (!key) return reply('🪷 Configura canvasKey en config.ts o CANVAS_API_KEY.');
    const url = new URL(endpoint.path.replace(/^\//, ''), String((global as any).canvasApi).replace(/\/?$/, '/'));
    url.searchParams.set('apikey', key);
    const files = params.filter(p => p.type === 'File');
    const sources = [msg, msg.quoted].filter(source => source?.type === 'imageMessage' && typeof source.download === 'function');
    if (files.some((p, i) => p.required && !sources[i])) {
        return reply('🪷 Adjunta las imágenes que necesita este diseño. Puedes enviar una imagen respondiendo a otra.');
    }
    const form = new FormData();
    const body: Record<string, string> = {};
    fields.forEach((p, i) => {
        if (!values[i]) return;
        if (endpoint.method === 'GET') url.searchParams.set(p.name, values[i]);
        else if (p.location === 'formData') form.set(p.name, values[i]);
        else body[p.name] = values[i];
    });
    try {
        for (let i = 0; i < files.length && i < sources.length; i++) {
            const data = await sources[i].download();
            form.set(files[i].name, new Blob([new Uint8Array(data)]), 'image.png');
        }
        const multipart = params.some(p => p.location === 'formData');
        const response = await fetch(url, {
            method: endpoint.method,
            signal: AbortSignal.timeout(90000),
            ...(endpoint.method === 'GET' ? {} : {
                headers: multipart ? undefined : { 'Content-Type': 'application/json' },
                body: multipart ? form : JSON.stringify(body)
            })
        });
        const type = response.headers.get('content-type')?.split(';')[0] || '';
        if (!response.ok || !(type.startsWith('image/') || type === 'video/mp4')) {
            await response.body?.cancel();
            return reply(response.status === 401 || response.status === 403 ? '🪷 Revisa la API key de Canvas.' : '🪷 Canvas no pudo generar este diseño. Intenta más tarde.');
        }
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of response.body as any) {
            size += chunk.length;
            if (size > 20 * 1024 * 1024) throw new Error('size');
            chunks.push(chunk);
        }
        const media = Buffer.concat(chunks);
        return await sock.sendMessage(msg.from, type === 'video/mp4' ? { video: media, mimetype: type } : { image: media, mimetype: type }, { quoted: msg });
    } catch {
        return reply('🪷 No se pudo completar el diseño. Intenta de nuevo.');
    }
}
