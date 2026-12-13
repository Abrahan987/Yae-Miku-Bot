import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PlayAudioCache } from './play_cache.ts'

test('keeps the cache within its byte limit and evicts the least-recently-used entry', async t => {
    const directory = await mkdtemp(join(tmpdir(), 'yae-play-cache-test-'))
    t.after(() => rm(directory, { recursive: true, force: true }))

    const cache = new PlayAudioCache(join(directory, 'cache'), 12)
    const firstFile = join(directory, 'first.mp3')
    await writeFile(firstFile, '123456')

    const first = await cache.store('first', firstFile, 'audio/mpeg', 'mp3')
    assert.equal(first.cached, true)
    assert.equal(first.references, 1)
    await cache.release(first)

    const secondFile = join(directory, 'second.mp3')
    await writeFile(secondFile, 'abcdef')
    const second = await cache.store('second', secondFile, 'audio/mpeg', 'mp3')
    assert.equal(second.cached, true)
    await cache.release(second)

    const leasedFirst = await cache.acquire('first')
    assert.ok(leasedFirst)
    await cache.release(leasedFirst)

    const thirdFile = join(directory, 'third.mp3')
    await writeFile(thirdFile, 'ghijkl')
    const third = await cache.store('third', thirdFile, 'audio/mpeg', 'mp3')

    assert.equal(third.cached, true)
    await cache.release(third)
    assert.equal(await cache.acquire('second'), undefined)
    const cachedFirst = await cache.acquire('first')
    const cachedThird = await cache.acquire('third')
    assert.ok(cachedFirst)
    assert.ok(cachedThird)
    assert.equal(await readFile(cachedFirst.file, 'utf8'), '123456')
    assert.equal(await readFile(cachedThird.file, 'utf8'), 'ghijkl')
    await cache.release(cachedFirst)
    await cache.release(cachedThird)

    const oversizedFile = join(directory, 'large.mp3')
    await writeFile(oversizedFile, '0123456789012')
    const oversized = await cache.store('large', oversizedFile, 'audio/mpeg', 'mp3')

    assert.equal(oversized.cached, false)
    assert.equal((await stat(oversized.file)).size, 13)
    await cache.release(oversized)
    await assert.rejects(stat(oversized.file), { code: 'ENOENT' })
})

test('does not evict an entry while it is leased', async t => {
    const directory = await mkdtemp(join(tmpdir(), 'yae-play-cache-test-'))
    t.after(() => rm(directory, { recursive: true, force: true }))

    const cache = new PlayAudioCache(join(directory, 'cache'), 10)
    const firstFile = join(directory, 'first.mp3')
    await writeFile(firstFile, '123456')
    const first = await cache.store('first', firstFile, 'audio/mpeg', 'mp3')
    await cache.release(first)
    const lease = await cache.acquire('first')
    assert.ok(lease)

    const secondFile = join(directory, 'second.mp3')
    await writeFile(secondFile, 'abcdef')
    const second = await cache.store('second', secondFile, 'audio/mpeg', 'mp3')

    assert.equal(second.cached, false)
    assert.equal((await stat(lease.file)).size, 6)
    await cache.release(second)
    await cache.release(lease)
})
