import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('subbots reintentan la versión tras un fallo y no dejan temporizadores si abren rápido', async t => {
    const before = process.cwd()
    const dir = await mkdtemp(join(tmpdir(), 'yae-subs-test-'))
    process.chdir(dir)
    const fakes = new Map([
        ['baileys', `
            let calls = 0
            export const useMultiFileAuthState = async () => ({ state: { creds: { registered: true } }, saveCreds() {} })
            export async function fetchLatestWaWebVersion() {
                if (++calls === 1) throw Error('sin red')
                return { isLatest: true, version: [2, 3, 4] }
            }
            export async function fetchLatestBaileysVersion() { throw Error('sin respaldo') }
            export const makeCacheableSignalKeyStore = () => ({})
            export const DisconnectReason = {}
            export const Browsers = { macOS: () => [] }
            export default function makeSocket() {
                const listeners = new Map()
                return { ev: { on: (name, fn) => listeners.set(name, fn), removeAllListeners: () => listeners.clear() },
                         open: () => listeners.get('connection.update')({connection:'open'}) }
            }`],
        ['#handler', 'export const handler = sock => sock.open()'],
        ['./botcontext.ts', 'export const makeBaileysSignalRepository = () => {}; export const trackBotConnection = () => {}'],
        ['./subbot_config.ts', 'export const initializeSubBotConfig = () => {}']
    ])
    const hooks = registerHooks({
        resolve(specifier, ctx, next) {
            if (ctx.parentURL?.endsWith('/subbot.ts') && fakes.has(specifier)) {
                return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(fakes.get(specifier)) }
            }
            return next(specifier, ctx)
        }
    })
    t.after(async () => {
        hooks.deregister()
        process.chdir(before)
        await rm(dir, { recursive: true, force: true })
    })
    const { startSubBot, removeSubBot, getActiveBots } = await import('../src/lib/subbot.ts')
    const config = { phone: '12345678901', isCode: false, mainSocket: null, mainChat: '', mainMsg: null }
    const timeout = t.mock.method(global, 'setTimeout')
    try {
        await assert.rejects(startSubBot(config), /sin respaldo/)
        await startSubBot(config)
        assert.equal(getActiveBots().has(config.phone), true)
        assert.equal(timeout.mock.calls.some(call => call.arguments[1] === 120000), false)
    } finally {
        removeSubBot(config.phone)
    }
})
