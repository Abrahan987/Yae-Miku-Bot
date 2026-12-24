// Scraper de y2mate.lt: la web incrusta frame.y2meta-uk.com, que convierte con cnv.cx
const API = 'https://cnv.cx/v2'
const ORIGIN = 'https://frame.y2meta-uk.com'

export const y2mateHeaders = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    Origin: ORIGIN,
    Referer: `${ORIGIN}/`,
    Accept: '*/*'
}

export async function y2mate(videoId: string, format: 'mp3' | 'mp4', quality = format === 'mp3' ? 128 : 720) {
    const keyResponse = await fetch(`${API}/sanity/key?id=${encodeURIComponent(videoId)}`, {
        headers: { ...y2mateHeaders, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000)
    })
    if (!keyResponse.ok) throw new Error(`y2mate key HTTP ${keyResponse.status}`)
    const { key } = await keyResponse.json() as { key?: string }
    if (!key) throw new Error('y2mate no devolvió una key')

    const response = await fetch(`${API}/converter`, {
        method: 'POST',
        headers: { ...y2mateHeaders, 'Content-Type': 'application/x-www-form-urlencoded', key },
        body: new URLSearchParams({
            link: `https://youtu.be/${videoId}`,
            format,
            audioBitrate: String(format === 'mp3' ? quality : 128),
            videoQuality: String(format === 'mp4' ? quality : 720),
            filenameStyle: 'pretty',
            vCodec: 'h264'
        }),
        signal: AbortSignal.timeout(60000)
    })
    if (!response.ok) throw new Error(`y2mate converter HTTP ${response.status}`)
    const data = await response.json() as { url?: string; filename?: string }
    if (!data.url?.startsWith('https://')) throw new Error('y2mate no devolvió un enlace')

    return { url: data.url, filename: data.filename }
}
