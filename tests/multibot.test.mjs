import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { unwatchFile } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const cwd = process.cwd()
const dir = await mkdtemp(join(tmpdir(), 'yae-multi-'))
process.chdir(dir)
const { handler } = await import('../handler.ts')
unwatchFile(fileURLToPath(new URL('../config.ts', import.meta.url)))
const db = await import('../src/lib/database.ts')
const game = await import('../src/lib/gacha.ts')
const { serialize, lidCache } = await import('../src/lib/simple.ts')
const { isOwner } = await import('../src/lib/perms.ts')
const { commandMap } = await import('../src/lib/loader.ts')
const { getActiveBotSockets } = await import('../src/lib/botcontext.ts')
await db.loadDB()
after(async () => {
    db.db.close()
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true })
})
global.owner = '573001234567'
global.prefix = ['.']
global.noPrefix = false
const owner = global.owner + '@s.whatsapp.net'
const lid = '99887766@lid'
const user = '573001234568@s.whatsapp.net'
const group = '100@g.us'
let seq = 0
function socket(id, sub, lookup) {
    const listeners = new Map()
    const sent = []
    const sock = {
        user: { id }, ws: { isOpen: true }, subbotPhone: sub,
        ev: { on: (k, fn) => listeners.set(k, fn) },
        signalRepository: { lidMapping: { getPNForLID: lookup } },
        groupMetadata: async () => ({ participants: [] }),
        sendMessage: async (_, body) => {
            const key = { id: 'out-' + ++seq }
            sent.push({ ...body, key })
            return { key }
        },
        sent,
        emit: (k, data) => listeners.get(k)(data),
        async receive(text, who, quote, extra = {}, chat = group) {
            const key = { id: 'in-' + ++seq, remoteJid: chat, participant: who, ...extra }
            const message = quote ? { extendedTextMessage: { text, contextInfo: {
                stanzaId: quote, participant: id, quotedMessage: { imageMessage: { caption: 'roll' } }
            } } } : { conversation: text }
            return sock.emit('messages.upsert', { type: 'notify', messages: [{ key, message }] })
        }
    }
    handler(sock)
    return sock
}
const main = socket('50001@s.whatsapp.net', undefined, async id => id === lid ? owner : null)
const sub = socket('50002@s.whatsapp.net', '50002', async () => null)
const sub2 = socket('50003@s.whatsapp.net', '50003', async () => null)
const probe = async (sock, msg, extra, _, raw) => sock.sendMessage(msg.from, { text: String(extra.isOwner && isOwner(sock, msg, raw)) })
probe.plugin = { owner: true }
commandMap.set('probe', probe)
for (const [name, file] of [['rw', 'rollwaifu'], ['c', 'claim']]) {
    const plugin = await import('../src/plugins/' + file + '.ts')
    plugin.default.plugin = { needsGroupMetadata: plugin.needsGroupMetadata }
    commandMap.set(name, plugin.default)
}
commandMap.set('harem', (await import('../src/plugins/harem.ts')).default)

test('el subbot consulta al principal para un owner LID y no acepta menciones ni IDs numéricos coincidentes', async () => {
    await sub.receive('.probe', lid)
    assert.equal(sub.sent.at(-1)?.text, 'true')
    await sub.receive('.probe', user, 'quote')
    assert.match(sub.sent.at(-1).text, /owner/)
    assert.equal(isOwner(sub, { isGroup: true, sender: owner }, { key: { participant: global.owner + '@lid' } }), false)
    assert.equal(isOwner(sub, { isGroup: true }, { key: { fromMe: true } }), false)
    assert.equal(isOwner(sub, { isGroup: true }, { key: { participant: lid, participantAlt: user } }), false)
    assert.equal(isOwner(sub, { isGroup: true }, { key: {}, participant: owner }), true)
    assert.equal(isOwner(sub, { isGroup: false }, { key: { remoteJid: lid, remoteJidAlt: owner } }), true)
    await sub2.emit('lid-mapping.update', { lid: '901@lid', pn: owner })
    await sub2.receive('.probe', '901@lid')
    assert.equal(sub2.sent.at(-1).text, 'true')
})

test('rw en sub, c citado en otro sub y harem en el principal, sin mezclar grupos', async t => {
    t.mock.method(global, 'fetch', async url => String(url).endsWith('.jpg')
        ? new Response(Buffer.from([255,216,255,217]))
        : Response.json([{ file_url: 'https://example.invalid/image.jpg' }]))
    const early = '902@lid'
    await sub.receive('.rw', early)
    const roll = sub.sent.at(-1)
    assert.ok(roll?.image, roll?.text)
    const id = roll.key.id
    const charId = game.getRoll(group, id).charId
    const start = sub2.sent.length
    await sub2.receive('c', user)
    await sub2.receive('c', user, 'not-a-roll')
    await sub2.receive('c', user, id, {}, '200@g.us')
    assert.equal(sub2.sent.length, start)
    await sub2.receive('c', owner, id)
    assert.match(sub2.sent.at(-1).text, /protegido/)
    await sub2.receive('c', early, id, { participantAlt: user })
    assert.match(sub2.sent.at(-1).text, /ha sido reclamado/)
    assert.equal(game.getClaim(group, charId).userJid, user)
    await main.receive('.harem', user)
    assert.ok(main.sent.at(-1).text.includes(game.getCatalog().byId.get(charId).name), main.sent.at(-1).text)
    assert.equal(game.getHarem('200@g.us', user).length, 0)
    assert.ok(game.cdLeft(user, game.cd.roll(group)) > 0)
    assert.ok(game.cdLeft(user, game.cd.claim(group)) > 0)
    await main.receive('.c', owner, id)
    assert.match(main.sent.at(-1).text, /ya ha sido reclamado/)
    assert.equal(game.getClaim(group, charId).userJid, user)
})

test('personajes antiguos bajo LID se recuperan al conocer el número', async () => {
    const chat = '212@g.us'
    const alias = '123123@lid'
    const char = game.getCatalog().all[0]
    game.setClaim(chat, char.id, alias)
    await sub.receive('.harem', alias, null, { participantAlt: user }, chat)
    lidCache.clear()
    await main.receive('.harem', user, null, {}, chat)
    assert.ok(main.sent.at(-1).text.includes(char.name))
    assert.equal(game.getHarem(chat, user).length, 1)
    assert.equal(game.getHarem(chat, alias).length, 0)
})

test('la caché de multimedia conserva la referencia, aísla sockets y descarta miniaturas', () => {
    const original = { key: { id: 'media', remoteJid: group, participant: user },
        message: { imageMessage: { directPath: '/test', mediaKey: Buffer.alloc(32), jpegThumbnail: Buffer.alloc(50000) } } }
    serialize(main, original)
    const reply = { key: { id: 'reply', remoteJid: group, participant: user },
        message: { extendedTextMessage: { text: 'test', contextInfo: { stanzaId: 'media',
            quotedMessage: { imageMessage: { caption: 'hola' } } } } } }
    const quoted = serialize(main, reply).quoted.msg
    assert.equal(quoted.directPath, '/test')
    assert.equal(quoted.caption, 'hola')
    assert.equal(quoted.jpegThumbnail, undefined)
    assert.equal(serialize(sub, reply).quoted.msg.directPath, undefined)
})

test('mensajes concurrentes con el mismo LID comparten una sola consulta', async () => {
    let calls = 0
    const bot = socket('50004@s.whatsapp.net', '50004', async () => {
        calls++
        await new Promise(resolve => setTimeout(resolve, 10))
        return owner
    })
    await Promise.all(Array.from({ length: 15 }, () => bot.receive('.probe', '990001@lid')))
    assert.equal(calls, 1)
    assert.equal(bot.sent.length, 15)
    assert.ok(bot.sent.every(m => m.text === 'true'))
    await bot.emit('connection.update', { connection: 'close' })
    assert.ok(!getActiveBotSockets().includes(bot))
})

test('otra instancia con la misma base puede reclamar una tirada, una sola vez', async () => {
    const { execFileSync } = await import('node:child_process')
    const url = new URL('../src/lib/gacha.ts', import.meta.url).href
    const chat = '300@g.us'
    const charId = game.getCatalog().all[0].id
    const now = Date.now()
    const roll = { charId, rollerJid: user, createdAt: now, reservedUntil: now + 20000, expiresAt: now + 60000, claimed: false }
    game.registerRoll(chat, 'restart', roll)
    const script = `import {claimRoll} from ${JSON.stringify(url)};
        console.log(claimRoll('300@g.us', 'restart', '${user}', 3000).status)`
    const result = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: dir, encoding: 'utf8' })
    assert.equal(result.trim(), 'ok')
    assert.equal(game.claimRoll(chat, 'restart', owner, 0).status, 'claimed')
    assert.equal(game.getClaim(chat, charId).userJid, user)
    game.registerRoll(chat, 'expired', { ...roll, charId: 'expired', reservedUntil: now - 2000, expiresAt: now - 1 })
    assert.equal(game.claimRoll(chat, 'expired', owner, 0).status, 'expired')
    assert.equal(game.getClaim(chat, 'expired'), undefined)
})

test('el owner se reconoce por la consulta inversa del principal sin depender de alias de perfil', async () => {
    const sender = '9011111@lid'
    main.signalRepository.lidMapping.getLIDForPN = async pn => pn === owner ? sender : null
    await sub2.receive('.probe', sender, null, {}, '400@g.us')
    assert.equal(sub2.sent.at(-1).text, 'true')
    const stranger = '9011112@lid'
    db.db.prepare('INSERT OR REPLACE INTO whatsapp_name_aliases(lid,phone) VALUES (?, ?)').run(stranger, owner)
    await sub.receive('.probe', stranger, null, {}, '401@g.us')
    assert.match(sub.sent.at(-1).text, /owner/)
})
