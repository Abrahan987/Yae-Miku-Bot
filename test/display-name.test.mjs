import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('names survive restarts and tagall keeps each original mention', async t => {
    const previous = process.cwd();
    const dir = mkdtempSync(join(tmpdir(), 'yae-names-'));
    process.chdir(dir);
    let db;
    t.after(() => {
        db?.close();
        process.chdir(previous);
        rmSync(dir, { recursive: true, force: true });
    });
    const database = await import('../src/lib/database.ts');
    db = database.db;
    await database.loadDB();

    const { displayUserName, rememberMessageName } = await import('../src/lib/display-name.ts');
    const phone = '12345678@s.whatsapp.net';
    const unrelatedLid = '12345678@lid';
    const alias = '87654321@lid';
    const msg = { sender: phone, pushName: 'Ana', from: 'group@g.us', isGroup: true };
    rememberMessageName('Ana', phone, alias);
    rememberMessageName('Usuario', phone);
    assert.equal(displayUserName(unrelatedLid, msg), 'Usuario');
    assert.equal(displayUserName(unrelatedLid, msg, null, { name: '+12 345-678' }), 'Usuario');
    assert.equal(displayUserName(unrelatedLid, msg, null, { notify: unrelatedLid, name: 'Luna' }), 'Luna');

    const fresh = await import('../src/lib/display-name.ts?empty-cache');
    assert.equal(fresh.displayUserName(alias), 'Ana');
    assert.equal(fresh.displayUserName('12345678:2@s.whatsapp.net'), 'Ana');
    rememberMessageName('Mar', phone, alias);
    assert.equal(fresh.displayUserName(alias), 'Mar');

    const { default: tagall } = await import('../src/plugins/tagall.ts');
    const participants = [{ id: alias }, { id: unrelatedLid }];
    let sent;
    const sock = {
        groupMetadata: async () => ({ participants }),
        sendMessage: async (_to, message) => { sent = message; }
    };
    await tagall(sock, { ...msg, pushName: 'Mar' }, { args: [] });
    assert.match(sent.text, /> @Mar\n> @Usuario\n/u);
    assert.doesNotMatch(sent.text, /12345678|87654321/);
    assert.deepEqual(sent.mentions, [alias, unrelatedLid]);
});
