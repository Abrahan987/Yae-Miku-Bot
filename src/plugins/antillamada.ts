import { getSetting, setSetting } from '../lib/database.ts'
import { isMainBot, isOwner, isSubbotPrivateModeOwner } from '../lib/perms.ts'
import { getActiveBots } from '../lib/subbot.ts'

export const command = ['antillamada', 'anticall']
export const category = 'socket'
export const description = 'Rechaza las llamadas que recibe el bot.'

const key = (sock: any) => `anticall:${String(sock.user?.id || '').split(':')[0].split('@')[0]}`
const warned = new Map<string, number>()

export async function handleCalls(sock: any, calls: any[]) {
    if (getSetting(key(sock)) !== '1') return

    for (const call of calls) {
        if (call.status !== 'offer') continue
        try {
            await sock.rejectCall(call.id, call.from)

            // Un solo aviso cada 10 minutos, y nunca a grupos
            const id = `${key(sock)}:${call.from}`
            if (call.isGroup || Date.now() - (warned.get(id) || 0) < 600000) continue
            warned.set(id, Date.now())
            await sock.sendMessage(call.from, { text: '🍓 No recibo llamadas. Escríbeme un mensaje.' })
        } catch (error: any) {
            console.error('[ANTILLAMADA]', error.message)
        }
    }
}

export default async function (sock: any, msg: any, extra: any, _db: any, rawMsg: any) {
    const phone = [...getActiveBots().entries()].find(([, bot]) => bot === sock)?.[0]
    const allowed = isMainBot(sock)
        ? isOwner(sock, msg, rawMsg)
        : !!phone && isSubbotPrivateModeOwner(sock, msg, rawMsg, phone)
    if (!allowed) return msg.reply('🪷 Solo el dueño de este bot puede usar este comando.')

    const arg = String(extra?.args?.[0] || '').toLowerCase()
    if (arg !== 'on' && arg !== 'off') {
        const state = getSetting(key(sock)) === '1' ? 'activado' : 'desactivado'
        return msg.reply(`🪷 Antillamada ${state}. Usa *antillamada on* o *antillamada off*.`)
    }

    setSetting(key(sock), arg === 'on' ? '1' : '0')
    return msg.reply(`🪷 Antillamada ${arg === 'on' ? 'activado' : 'desactivado'}.`)
}
