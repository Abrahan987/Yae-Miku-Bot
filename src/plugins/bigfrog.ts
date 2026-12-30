type Design = {
    path: string;
    title: string;
    format: 'query' | 'body' | 'formData';
    fields: string[];
    required: number;
    photos: number;
    minPhotos: number;
    example: string;
};

const designs = new Map<string, Design>([
    ['brat', {
        path: '/brat', title: 'Brat Generator', format: 'query',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola'
    }],
    ['calliphone', {
        path: '/canvas-calliphone', title: 'Llamada de iPhone', format: 'formData',
        fields: ['name', 'duration'], required: 2,
        photos: 1, minPhotos: 0, example: 'Llegó el pavo | 1:00'
    }],
    ['catatan', {
        path: '/canvas-catatan', title: 'Notas', format: 'body',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['chatml', {
        path: '/canvas-chatml', title: 'Chat de Mobile Legends', format: 'formData',
        fields: ['tag', 'name', 'message', 'message2', 'message3', 'message4'], required: 3,
        photos: 1, minPhotos: 0, example: 'ABC | Luna | Hola'
    }],
    ['detaildana', {
        path: '/canvas-detaildana', title: 'DANA · Muestra', format: 'body',
        fields: ['date', 'accountId', 'amount', 'name', 'phone'], required: 5,
        photos: 0, minPhotos: 0, example: '12 Mei 2026 | 12345678 | 10000 | Demo | 081234567890'
    }],
    ['fakecalldc2', {
        path: '/canvas-fakecalldc2', title: 'Videollamada de Discord', format: 'formData',
        fields: [], required: 0,
        photos: 2, minPhotos: 2, example: ''
    }],
    ['fakedonate', {
        path: '/canvas-fakedonate', title: 'Donación · Muestra', format: 'body',
        fields: ['amount', 'name', 'message'], required: 3,
        photos: 0, minPhotos: 0, example: '10000 | Luna | Gracias'
    }],
    ['fakefb', {
        path: '/canvas-fakefb', title: 'Publicación de Facebook', format: 'formData',
        fields: ['name', 'time', 'caption', 'reactions', 'shares'], required: 3,
        photos: 2, minPhotos: 0, example: 'Luna | 1 jam | Hola'
    }],
    ['fakegrupip', {
        path: '/canvas-fakegrupip', title: 'Grupo de WhatsApp · iPhone', format: 'formData',
        fields: ['name', 'members', 'bio'], required: 2,
        photos: 1, minPhotos: 0, example: 'Big Frog | 32'
    }],
    ['fakeseabank', {
        path: '/canvas-fakeseabank', title: 'SeaBank · Muestra', format: 'body',
        fields: ['amount'], required: 1,
        photos: 0, minPhotos: 0, example: '10000'
    }],
    ['globalml', {
        path: '/canvas-globalml', title: 'Ranking de Mobile Legends', format: 'formData',
        fields: ['name', 'rank', 'points', 'matches', 'points2', 'matches2'], required: 6,
        photos: 1, minPhotos: 1, example: 'Luna | 1 | 100 | 10 | 200 | 20'
    }],
    ['grupwaandro', {
        path: '/canvas-grupwaandro', title: 'Grupo de WhatsApp · Android', format: 'formData',
        fields: ['name', 'members', 'bio', 'pencil'], required: 2,
        photos: 1, minPhotos: 0, example: 'Big Frog | 20'
    }],
    ['historyml', {
        path: '/canvas-historyml', title: 'Historial de Mobile Legends', format: 'formData',
        fields: ['stars', 'kills', 'deaths', 'assists'], required: 4,
        photos: 1, minPhotos: 1, example: '20 | 4 | 2 | 1'
    }],
    ['idelyric', {
        path: '/canvas-idelyric', title: 'IDE Lyric', format: 'body',
        fields: ['line1', 'line2', 'line3', 'line4', 'line5', 'line6', 'line7', 'line8', 'line9', 'line10', 'line11', 'line12'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['idelyric2', {
        path: '/canvas-idelyric2', title: 'IDE Lyric 2', format: 'body',
        fields: ['line1', 'line2', 'line3', 'line4', 'line5', 'line6', 'line7', 'line8', 'line9', 'line10', 'line11', 'line12'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['idelyric3', {
        path: '/canvas-idelyric3', title: 'IDE Lyric 3', format: 'body',
        fields: ['line1', 'line2', 'line3', 'line4', 'line5', 'line6', 'line7', 'line8', 'line9', 'line10', 'line11', 'line12'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['igreply', {
        path: '/canvas-igreply', title: 'Respuesta de Instagram', format: 'formData',
        fields: ['caption', 'reactions', 'time', 'label'], required: 1,
        photos: 1, minPhotos: 1, example: 'Hola'
    }],
    ['introvid', {
        path: '/canvas-introvid', title: 'Intro animada', format: 'body',
        fields: ['text', 'theme'], required: 1,
        photos: 0, minPhotos: 0, example: 'FROG'
    }],
    ['iqc4', {
        path: '/canvas-iqc4', title: 'Chat de iPhone 4', format: 'formData',
        fields: ['text'], required: 1,
        photos: 1, minPhotos: 0, example: 'Hola'
    }],
    ['iqc5', {
        path: '/canvas-iqc5', title: 'Chat de iPhone 5', format: 'formData',
        fields: ['text'], required: 1,
        photos: 1, minPhotos: 0, example: 'Hola'
    }],
    ['iqcgrup', {
        path: '/canvas-iqcgrup', title: 'Chat grupal', format: 'formData',
        fields: ['name', 'message', 'time'], required: 2,
        photos: 1, minPhotos: 0, example: 'Luna | Hola'
    }],
    ['memetesla', {
        path: '/canvas-memetesla', title: 'Meme de Tesla', format: 'body',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola'
    }],
    ['mograph', {
        path: '/canvas-mograph', title: 'Motion graphics', format: 'formData',
        fields: ['name'], required: 1,
        photos: 2, minPhotos: 1, example: 'Luna'
    }],
    ['nulis2', {
        path: '/canvas-nulis2', title: 'Texto manuscrito', format: 'body',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['nulissurat', {
        path: '/canvas-nulissurat', title: 'Carta manuscrita', format: 'body',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['poster', {
        path: '/canvas-poster', title: 'Póster', format: 'formData',
        fields: ['name', 'title', 'description'], required: 3,
        photos: 1, minPhotos: 1, example: 'Luna | Estrellas | Una historia'
    }],
    ['posterfilm', {
        path: '/canvas-posterfilm', title: 'Póster de película', format: 'formData',
        fields: ['title', 'year', 'genre', 'director', 'producer', 'cast'], required: 6,
        photos: 1, minPhotos: 1, example: 'Luna | 2026 | Drama | Ana | Leo | Sol'
    }],
    ['posterlagu', {
        path: '/canvas-posterlagu', title: 'Póster de canción', format: 'formData',
        fields: ['artist', 'title'], required: 2,
        photos: 1, minPhotos: 1, example: 'Luna | Estrellas'
    }],
    ['postermusic', {
        path: '/canvas-postermusic', title: 'Póster musical', format: 'formData',
        fields: ['song1', 'song2', 'song3', 'song4'], required: 1,
        photos: 1, minPhotos: 0, example: 'Moon'
    }],
    ['postermusic2', {
        path: '/canvas-postermusic2', title: 'Póster musical 2', format: 'formData',
        fields: ['song1', 'song2', 'song3', 'song4'], required: 1,
        photos: 1, minPhotos: 0, example: 'Moon'
    }],
    ['postermusic3', {
        path: '/canvas-postermusic3', title: 'Póster musical 3', format: 'formData',
        fields: ['text', 'song'], required: 2,
        photos: 1, minPhotos: 1, example: 'Hola | Moon'
    }],
    ['postermusic4', {
        path: '/canvas-postermusic4', title: 'Póster musical 4', format: 'formData',
        fields: ['song1', 'song2', 'song3', 'song4'], required: 1,
        photos: 1, minPhotos: 0, example: 'Moon'
    }],
    ['postermusicvid', {
        path: '/canvas-postermusicvid', title: 'Póster musical animado', format: 'formData',
        fields: ['song1', 'song2', 'song3', 'song4'], required: 1,
        photos: 1, minPhotos: 0, example: 'Moon'
    }],
    ['profileff2', {
        path: '/canvas-profileff2', title: 'Perfil de Free Fire', format: 'body',
        fields: ['name', 'region', 'level', 'likes', 'userId', 'bio'], required: 5,
        photos: 0, minPhotos: 0, example: 'Luna | Peru | 50 | 100 | 123456'
    }],
    ['profileig2', {
        path: '/canvas-profileig2', title: 'Perfil de Instagram', format: 'formData',
        fields: ['name', 'username', 'posts', 'followers', 'following', 'bio', 'song'], required: 5,
        photos: 1, minPhotos: 1, example: 'Luna | luna | 10 | 200 | 10'
    }],
    ['profiletiktok', {
        path: '/canvas-profiletiktok', title: 'Perfil de TikTok', format: 'formData',
        fields: ['name', 'username', 'following', 'followers', 'likes', 'bio', 'note', 'badge'], required: 5,
        photos: 1, minPhotos: 0, example: 'Luna | luna | 10 | 200 | 10'
    }],
    ['profiletiktok2', {
        path: '/canvas-profiletiktok2', title: 'Perfil de TikTok 2', format: 'formData',
        fields: ['name', 'username', 'following', 'followers', 'likes', 'bio'], required: 5,
        photos: 1, minPhotos: 1, example: 'Luna | luna | 10 | 200 | 10'
    }],
    ['cita', {
        path: '/canvas-quote', title: 'Cita', format: 'body',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Nos vemos mañana'
    }],
    ['quote-duo', {
        path: '/canvas-quote-duo', title: 'Cita a dos tonos', format: 'body',
        fields: ['top', 'bottom', 'author'], required: 2,
        photos: 0, minPhotos: 0, example: 'Hola | Mundo'
    }],
    ['quote2', {
        path: '/canvas-quote2', title: 'Cita con fondo', format: 'formData',
        fields: ['text'], required: 1,
        photos: 1, minPhotos: 0, example: 'Hola mundo'
    }],
    ['quote4', {
        path: '/canvas-quote4', title: 'Cita en papel', format: 'body',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['quote6', {
        path: '/canvas-quote6', title: 'Cita manuscrita', format: 'body',
        fields: ['text'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola mundo'
    }],
    ['quote7', {
        path: '/canvas-quote7', title: 'Cita editorial', format: 'body',
        fields: ['title', 'text', 'number'], required: 2,
        photos: 0, minPhotos: 0, example: 'Luna | Hola mundo'
    }],
    ['quotechat', {
        path: '/canvas-quotechat', title: 'Cita con retrato', format: 'formData',
        fields: ['title', 'message', 'author'], required: 2,
        photos: 1, minPhotos: 1, example: 'Luna | Hola mundo'
    }],
    ['starboy', {
        path: '/canvas-starboy', title: 'Starboy', format: 'formData',
        fields: [], required: 0,
        photos: 1, minPhotos: 1, example: ''
    }],
    ['telegramprofile', {
        path: '/canvas-telegramprofile', title: 'Perfil de Telegram', format: 'formData',
        fields: ['name', 'channel', 'username', 'birthday', 'bio'], required: 5,
        photos: 2, minPhotos: 1, example: 'Luna | Sol | luna | 13 Dec | Hola'
    }],
    ['typography', {
        path: '/canvas-typography', title: 'Tipografía animada', format: 'formData',
        fields: ['line1', 'line2', 'line3', 'line4', 'line5', 'line6', 'line7', 'line8', 'line9', 'line10', 'line11', 'line12', 'line13', 'line14'], required: 1,
        photos: 2, minPhotos: 1, example: 'Hola'
    }],
    ['videotron', {
        path: '/canvas-videotron', title: 'Pantalla urbana', format: 'body',
        fields: ['message', 'sender'], required: 1,
        photos: 0, minPhotos: 0, example: 'Hola'
    }],
    ['carbon', {
        path: '/carbon', title: 'Carbon', format: 'body',
        fields: ['code'], required: 1,
        photos: 0, minPhotos: 0, example: 'const saludo = "Hola"'
    }],
    ['elige', {
        path: '/roulette', title: 'Elige entre varias opciones', format: 'query',
        fields: ['options'], required: 1,
        photos: 0, minPhotos: 0, example: 'Azul | Verde | Rojo'
    }],
]);

export const category = 'canvas';
export const command = [...designs.keys()];
export const menu = command.map(name => ({ command: [name], description: designs.get(name)!.title }));
export const needsGroupMetadata = false;

export default async function (sock: any, msg: any, extra: any) {
    const name = extra.command;
    const design = designs.get(name);
    if (!design) return;

    const text = (extra.rawArgs || '').trim();
    const photos = design.photos ? [msg, msg.quoted].filter(m => m?.type === 'imageMessage').slice(0, design.photos) : [];
    const prefix = extra.text?.startsWith('#') ? '#' : '.';
    const hint = design.minPhotos === 2 ? 'Envía una foto respondiendo a otra.' :
        design.minPhotos ? 'Adjunta una foto o responde a una.' : '';
    const usage = () => msg.reply([`🪷 *${design.title}*`, hint, `> ${prefix}${name} ${design.example}`.trim()].filter(Boolean).join('\n'));
    let values = text ? [text] : [];
    if (name === 'elige') {
        const options = text.split('|').map((s: string) => s.trim()).filter(Boolean);
        if (options.length < 2 || options.length > 24) return usage();
        values = [JSON.stringify(options)];
    } else if (design.fields.length > 1 && text) {
        values = text.split('|').map((s: string) => s.trim());
    }
    if (photos.length < design.minPhotos || values.length > design.fields.length ||
        design.fields.slice(0, design.required).some((_, i) => !values[i])) return usage();

    const { api2, key2 } = global as any;
    if (!key2) return msg.reply('🪷 Falta configurar la clave de Big Frog.');
    try {
        const url = new URL(design.path, api2);
        const headers = new Headers({ Authorization: `Bearer ${key2}` });
        const data = Object.fromEntries(design.fields.flatMap((field, i) => values[i] ? [[field, values[i]]] : []));
        let body: string | FormData | undefined;
        if (design.format === 'query') {
            url.search = new URLSearchParams(data).toString();
        } else if (design.format === 'body') {
            headers.set('Content-Type', 'application/json');
            body = JSON.stringify(data);
        } else {
            const form = new FormData();
            for (const [field, value] of Object.entries(data)) form.set(field, String(value));
            for (const [i, photo] of photos.entries()) {
                const bytes = await photo.download();
                if (!bytes?.length) return msg.reply('🪷 Vuelve a enviar la foto.');
                const type = photo.msg?.mimetype || 'image/jpeg';
                const file = new Blob([new Uint8Array(bytes)], { type });
                form.set(i ? 'image2' : 'image', file, 'foto.' + type.split('/')[1]);
            }
            body = form;
        }
        const response = await fetch(url, {
            method: body ? 'POST' : 'GET', headers, body, redirect: 'error', signal: AbortSignal.timeout(90000)
        });
        const mime = response.headers.get('content-type')?.split(';')[0] || '';
        if (!response.ok || !response.body || !/^(image\/(png|jpeg|webp|gif)|video\/mp4)$/.test(mime)) {
            await response.body?.cancel();
            if ([400, 422].includes(response.status)) return usage();
            if ([401, 403].includes(response.status)) return msg.reply('🪷 Revisa la clave de Big Frog.');
            return msg.reply('🪷 El diseño no está disponible ahora.');
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of response.body as any) {
            size += chunk.length;
            if (size > 20 * 1024 * 1024) throw new Error('Media too large');
            chunks.push(Buffer.from(chunk));
        }
        const media = Buffer.concat(chunks);
        if (!media.length) throw new Error('Empty response');
        const content = mime === 'video/mp4' ? { video: media } :
            mime === 'image/gif' ? { document: media, fileName: 'eleccion.gif', caption: decodeURIComponent(response.headers.get('x-winner') || '') } :
            { image: media };
        return sock.sendMessage(msg.from, { ...content, mimetype: mime }, { quoted: msg });
    } catch {
        return msg.reply('🪷 No pude crear el diseño. Inténtalo de nuevo.');
    }
}
