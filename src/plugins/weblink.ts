import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { startSubBot, listActiveBots, normalizePhone } from '../lib/subbot.ts'

export const command = ['weblink', 'vincular']
export const category = 'socket'
export const description = 'Página para vincular tu número como sub-bot.'

const BASE = 'http://64.20.54.50:25650'
const PORT = 25650
const MAX_SUBS = 60
const tickets = new Map<string, any>()

const page = `<!doctype html><html lang="es">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vincular Yae</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#160b18;color:#fff;font-family:sans-serif;text-align:center}
main{width:min(90%,340px)}select,input,button{width:100%;box-sizing:border-box;margin:6px 0;padding:14px;border-radius:12px;border:0;font-size:16px}
button{background:#ff7ab2;font-weight:bold}#c{font-size:34px;letter-spacing:4px;margin:16px}</style>
<main><h2>🌸 Vincular sub-bot</h2>
<p>Solo vincula <b>tu propio número</b>. Quien vincule tu cuenta puede leer y enviar mensajes. Nunca escribas un código que te haya mandado otra persona.</p>
<select id="p"><option value="57">Colombia +57</option><option value="52">México +52</option><option value="51">Perú +51</option><option value="54">Argentina +54</option><option value="56">Chile +56</option><option value="58">Venezuela +58</option><option value="593">Ecuador +593</option><option value="595">Paraguay +595</option><option value="">Otro (escribe el código del país)</option></select>
<input id="n" inputmode="numeric" placeholder="Tu número">
<button id="b">Generar código</button><div id="c"></div><p id="m"></p></main>
<script>b.onclick=async()=>{b.disabled=true;c.textContent='';m.textContent='Generando...'
try{const r=await fetch(location.pathname,{method:'POST',body:p.value+n.value});const d=await r.json()
if(!r.ok)throw Error(d.error);c.textContent=d.code;m.textContent='WhatsApp > Dispositivos vinculados > Vincular con número de teléfono'}
catch(e){m.textContent=e.message;b.disabled=false}}</script>`

// Se hace pasar por el bot principal para capturar el código y mostrarlo en la web
function getCode(ticket: any, phone: string) {
    return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No llegó el código. Pide otro enlace.')), 60000)
        const proxy = Object.create(ticket.sock)
        proxy.sendMessage = (chat: string, content: any, options?: any) => {
            const text = String(content?.text || '')
            if (/^[A-Z0-9]{4}-?[A-Z0-9]{4,5}$/.test(text)) {
                clearTimeout(timer)
                resolve(text)
                return Promise.resolve({})
            }
            if (text.includes('𝗖𝗢́𝗗𝗜𝗚𝗢')) return Promise.resolve({})
            return ticket.sock.sendMessage(chat, content, options)
        }
        startSubBot({ phone, isCode: true, mainSocket: proxy, mainChat: ticket.msg.from, mainMsg: ticket.msg })
            .catch(error => { clearTimeout(timer); reject(error) })
    })
}

const server = createServer(async (req, res) => {
    const id = String(req.url).slice(1)
    console.log('[WEBLINK] Visita', req.method, req.socket.remoteAddress)
    const json = (status: number, body: object) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    const ticket = tickets.get(id)
    if (!ticket || ticket.expires < Date.now()) return json(404, { error: 'Enlace vencido. Usa .weblink otra vez.' })
    if (req.method !== 'POST') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page)

    try {
        let body = ''
        for await (const chunk of req) {
            body += chunk
            if (body.length > 40) return json(413, { error: 'Número no válido' })
        }
        const digits = body.replace(/\D/g, '')
        const phone = digits.length >= 8 && digits.length <= 15 ? normalizePhone(digits) : null
        if (!phone) return json(400, { error: 'Número no válido' })
        if (ticket.phone && phone !== ticket.phone) return json(403, { error: 'Usa el número desde el que pediste el enlace' })
        if (listActiveBots().length >= MAX_SUBS) return json(503, { error: 'No hay espacios disponibles' })
        if (!tickets.delete(id)) return json(409, { error: 'Este enlace ya se usó' })
        json(200, { code: await getCode(ticket, phone) })
    } catch (error: any) {
        console.error('[WEBLINK]', error.message)
        json(500, { error: error.message })
    }
})

export default async function (sock: any, msg: any) {
    if (!server.listening) {
        try {
            await new Promise<void>((ok, fail) => server.once('error', fail).listen(PORT, '0.0.0.0', () => ok()))
        } catch (error: any) {
            return msg.reply(`🍥 No se pudo abrir la página: ${error.code || error.message}`)
        }
    }

    try {
        let jid: string = msg.sender
        // En grupos, el número real puede venir en la lista de participantes aunque se vea el LID
        if (jid.endsWith('@lid') && msg.isGroup) {
            const { participants } = await sock.groupMetadata(msg.from)
            jid = participants.find((p: any) => p.id === jid || p.lid === jid)?.phoneNumber || jid
        }
        const phone = jid.endsWith('@lid') ? null : normalizePhone(jid.split('@')[0])
        if (!phone && msg.isGroup) return msg.reply('🌸 No pude ver tu número. Usa este comando en mi privado.')

        for (const [key, ticket] of tickets) if (ticket.sender === msg.sender || ticket.expires < Date.now()) tickets.delete(key)
        const id = randomBytes(12).toString('hex')
        tickets.set(id, { sock, msg, phone, sender: msg.sender, expires: Date.now() + 600000 })

        // La dirección va solo dentro del botón, no en el texto
        await sock.sendMessage(msg.from, {
            text: '🌸 *Vincular sub-bot*\nToca el botón. Dura 10 minutos y sirve una vez.',
            nativeFlow: [{ text: 'Abrir ventana', url: `${BASE}/${id}`, useWebview: true }]
        }, { quoted: msg })
    } catch (error: any) {
        console.error('[WEBLINK]', error)
        await msg.reply('🍥 No se pudo abrir la ventana.')
    }
}
