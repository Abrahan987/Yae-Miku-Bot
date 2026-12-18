import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import axios from 'axios'
import ytdl from '@distube/ytdl-core'
import { loadPlugins, commandMap } from '../src/lib/loader.ts'
import inter from '../src/plugins/inter.ts'

process.env.YAE_YTDLP = 'off'
const dir = await mkdtemp(join(tmpdir(), 'yae-test-'))
const previous = process.cwd()
const oldTmp = process.env.TMPDIR
const oldTemp = process.env.TEMP
process.chdir(dir)
process.env.TMPDIR = process.env.TEMP = dir
after(async () => {
    process.chdir(previous)
    for (const [name, value] of [['TEMP', oldTemp], ['TMPDIR', oldTmp]]) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
})

test('un plugin roto no bloquea el arranque, la recarga ni las eliminaciones', async t => {
    const log = t.mock.method(console, 'error', () => {})
    const a = join(dir, 'a.ts')
    const b = join(dir, 'b.ts')
    const source = (cmd, n) => "export const command = ['" + cmd + "']; export default () => " + n
    await writeFile(a, source('ping', 1))
    await writeFile(b, 'export const =')
    await loadPlugins(dir)
    assert.equal(commandMap.get('ping')(), 1)
    await writeFile(b, source('play', 2))
    await writeFile(a, 'throw Error("prueba")')
    await loadPlugins(dir)
    assert.equal(commandMap.get('ping')(), 1)
    assert.equal(commandMap.get('play')(), 2)
    assert.equal(log.mock.callCount(), 2)
    await unlink(b)
    await writeFile(a, source('ping', 3))
    await loadPlugins(dir)
    assert.equal(commandMap.get('ping')(), 3)
    assert.equal(commandMap.has('play'), false)
})

test('SQLite conserva los silencios por grupo y retira restricciones vencidas', async t => {
    const db = await import('../src/lib/database.ts')
    t.after(() => db.db.close())
    await db.loadDB()
    const group = '1@g.us'
    const ids = ['12345678901@s.whatsapp.net']
    db.setGroupUserMuted(group, ids, true)
    assert.equal(db.isGroupUserMuted(group, ids), true)
    assert.equal(db.isGroupUserMuted('2@g.us', ids), false)
    assert.equal(db.isGroupUserMuted(group, [...ids, '456@lid']), true)
    db.setGroupUserMuted(group, ids, false)
    assert.equal(db.isGroupUserMuted(group, ids), false)
    db.setGroupRestriction(group, 'test', 'admin', Date.now() - 100)
    assert.equal(db.getGroupRestriction(group), null)
    assert.equal(db.removeGroupRestriction(group), false)
    db.setGroupRestriction(group, 'activa', 'admin')
    assert.equal(db.getGroupRestriction(group).reason, 'activa')
})

const sender = '12345678901@s.whatsapp.net'
const media = { headers: { 'content-type': 'video/mp4' }, data: Buffer.from('0000ftypisom'), status: 200 }
test('las reacciones leen global.key en cada llamada y evitan la mención propia duplicada', async t => {
    const calls = []
    const sent = []
    t.mock.method(axios, 'get', async (_, opts) => {
        calls.push(opts.params)
        return media
    })
    const sock = { sendMessage: async (_, content) => sent.push(content) }
    const msg = { sender, from: '1@g.us', quoted: { sender } }
    for (const key of ['uno', 'dos']) {
        global.key = key
        await inter(sock, msg, { command: 'abrazo' })
    }
    assert.deepEqual(calls, ['uno', 'dos'].map(key => ({ inter: 'hug', key })))
    assert.equal(sent[0].caption.match(/@/g).length, 1)
    assert.equal(sent[0].gifPlayback, true)
})

test('Stellar sin clave, HTML disfrazado y 429 no se envían como vídeo', async t => {
    t.mock.method(console, 'error', () => {})
    const replies = []
    const msg = { sender, from: '1@g.us', reply: text => replies.push(text) }
    const get = t.mock.method(axios, 'get', async () => {
        if (replies.length === 1) return { ...media, data: Buffer.from('  <html>error') }
        throw { response: { status: 429 } }
    })
    global.key = ''
    await inter({}, msg, { command: 'slap' })
    assert.equal(get.mock.callCount(), 0)
    global.key = 'prueba'
    await inter({}, msg, { command: 'slap' })
    await inter({}, msg, { command: 'slap' })
    assert.equal(replies.length, 3)
    assert.match(replies[2], /saturada/)
})

test('play salta resultados nulos y libera la referencia aunque fallen ambas vistas previas', async t => {
    const { default: play } = await import('../src/plugins/play.ts')
    const { playAudioCache } = await import('../src/lib/play_cache.ts')
    t.mock.method(console, 'error', () => {})
    t.mock.method(console, 'warn', () => {})
    t.mock.method(global, 'fetch', async () => ({ ok: false, status: 503 }))
    const id = 'abc12345678'
    t.mock.method(axios, 'get', async () => ({
        status: 200, data: { status: true, result: [null, {}, { url: 'https://youtu.be/' + id }] }
    }))
    t.mock.method(ytdl, 'getInfo', async () => ({ formats: [] }))
    t.mock.method(ytdl, 'chooseFormat', () => ({ hasAudio: true, mimeType: 'audio/mpeg', container: 'mp3' }))
    const stream = t.mock.method(ytdl, 'downloadFromInfo', () => Readable.from([Buffer.from('ID3'), Buffer.alloc(2048)]))
    const sent = []
    const sock = { sendMessage: async (_, msg) => {
        if (msg.image) throw Error('sin miniatura')
        sent.push(msg)
    } }
    const msg = { from: '1@g.us', sender, reply: async () => { throw Error('sin texto') } }
    await play(sock, msg, { args: ['test'] })
    await play(sock, msg, { args: ['test'] })
    assert.equal(sent.length, 2)
    assert.equal(sent[0].mimetype, 'audio/mpeg')
    assert.equal(stream.mock.callCount(), 1)
    const entry = await playAudioCache.acquire(id)
    assert.equal(entry.references, 1)
    await playAudioCache.release(entry)
})

test('play rechaza el audio sobredimensionado y usa el siguiente proveedor', async t => {
    const { default: play } = await import('../src/plugins/play.ts')
    t.mock.method(console, 'error', () => {})
    t.mock.method(global, 'fetch', async () => ({ ok: false, status: 503 }))
    t.mock.method(ytdl, 'getInfo', async () => ({ formats: [] }))
    t.mock.method(ytdl, 'chooseFormat', () => ({
        hasAudio: true, mimeType: 'audio/mpeg', container: 'mp3', contentLength: String(129 * 1024 * 1024)
    }))
    const large = Readable.from([])
    t.mock.method(ytdl, 'downloadFromInfo', () => large)
    const id = 'abc12345679'
    const get = t.mock.method(axios, 'get', async url => url.endsWith('/search')
        ? { status: 200, data: { status: true, result: [{ url: 'https://youtu.be/' + id }] } }
        : { status: 200, headers: { 'content-type': 'audio/mpeg' }, data: Readable.from([Buffer.from('ID3'), Buffer.alloc(2048)]) })
    const sent = []
    await play({ sendMessage: async (_, msg) => sent.push(msg) }, { from: '1@g.us', sender }, { args: ['test'] })
    assert.equal(large.destroyed, true)
    assert.equal(get.mock.callCount(), 2)
    assert.equal(sent[1].mimetype, 'audio/mpeg')
})

test('play usa el audio local y entiende window["ytInitialData"] sin llamar a proveedores externos', { skip: process.platform === 'win32' }, async t => {
    const { default: play } = await import('../src/plugins/play.ts')
    const executable = join(dir, 'yt-dlp-test')
    await writeFile(executable, `#!/usr/bin/env node
const args = process.argv.slice(2)
if (args.at(-1) !== 'https://www.youtube.com/watch?v=abc12345680' || !args.includes('--ignore-config')) process.exit(1)
process.stdout.write(Buffer.concat([Buffer.from('0000ftypM4A '),Buffer.alloc(2048)]))
`, { mode: 0o700 })
    process.env.YAE_YTDLP = executable
    t.after(() => { process.env.YAE_YTDLP = 'off' })
    const videoRenderer = { videoId: 'abc12345680', lengthText: {simpleText: '3:00'} }
    const contents = [{itemSectionRenderer: {contents: [{videoRenderer}]}}]
    const data = {contents: {twoColumnSearchResultsRenderer: {primaryContents: {sectionListRenderer: {contents}}}}}
    t.mock.method(global, 'fetch', async () => new Response('<script>window["ytInitialData"] = ' + JSON.stringify(data) + ' ;  </script>'))
    const api = t.mock.method(axios, 'get', async () => { throw Error('unexpected API') })
    const scraper = t.mock.method(ytdl, 'getInfo', async () => { throw Error('unexpected scraper') })
    const sent = []
    await play({ sendMessage: async (_, body) => sent.push(body) }, { from: '1@g.us', sender }, { args: ['local'] })
    assert.equal(sent[1].mimetype, 'audio/mp4')
    assert.equal(api.mock.callCount(), 0)
    assert.equal(scraper.mock.callCount(), 0)
})

test('play sin yt-dlp conserva los respaldos y pausa el extractor si falla watch.html', async t => {
    const { default: play } = await import('../src/plugins/play.ts')
    process.env.YAE_YTDLP = join(dir, 'no-existe')
    t.after(() => { process.env.YAE_YTDLP = 'off' })
    for (const name of ['error', 'warn', 'log']) t.mock.method(console, name, () => {})
    t.mock.method(global, 'fetch', async url => {
        if (url.includes('/sanity/key')) return Response.json({key: 'test'})
        if (url.endsWith('/converter')) return Response.json({url:'https://example.invalid/audio'})
        return new Response('sin resultados')
    })
    const scraper = t.mock.method(ytdl, 'getInfo', async () => { throw Error('Error when parsing watch.html') })
    const calls = []
    t.mock.method(axios, 'get', async url => {
        if (url.endsWith('/search')) return {status: 200, data: {status: true, result: []}}
        calls.push(url)
        if (url.endsWith('/youtube')) return {status: 500, headers: { 'content-type': 'application/json' },
            data: Readable.from(['{}'])}
        return {status: 200, headers: { 'content-type': 'audio/mpeg' },
            data: Readable.from([Buffer.from('ID3'), Buffer.alloc(2048)])}
    })
    const sent = []
    for (const id of ['SaNQiEH6JO4', 'abc12345681']) {
        await play({ sendMessage: async (_, body) => sent.push(body) }, { from: '1@g.us', sender },
            { args: ['https://youtu.be/' + id] })
    }
    assert.equal(sent.filter(m => m.audio).length, 2)
    assert.equal(scraper.mock.callCount(), 1)
    assert.deepEqual(calls.slice(0,2), ['https://stellarwa.xyz/youtube', 'https://example.invalid/audio'])
})
