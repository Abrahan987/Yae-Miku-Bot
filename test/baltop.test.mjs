import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { generateWAMessageContent, proto } from 'baileys';

test('baltop prefers usernames and falls back to saved names', async t => {
    const previous = process.cwd();
    const dir = mkdtempSync(join(tmpdir(), 'yae-baltop-'));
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
    const { default: balance } = await import('../src/plugins/balance.ts');
    const group = '789123@g.us';
    const sender = '44119911@s.whatsapp.net';
    const quiet = '44112222@s.whatsapp.net';
    const quietLid = '98882222@lid';
    const artist = '44113333@s.whatsapp.net';
    const artistLid = '98883333@lid';
    const outsider = '98882222@s.whatsapp.net'; // Same digits as an unrelated member's LID.
    const otherOutsider = '44114444@s.whatsapp.net';
    const archived = '44116666@s.whatsapp.net';
    const archivedLid = '98886666@lid';
    const participants = [
        { id: quietLid },
        { id: artistLid, phoneNumber: artist, username: 'ana.arte' },
        { id: archivedLid }
    ];
    const insert = db.prepare('INSERT INTO users (jid, name, lid, yen, bank) VALUES (?, ?, ?, ?, ?)');
    insert.run(artist, 'Ana Artista', '', 80, 10);
    insert.run(quiet, 'Quiet Ana', quietLid, 10, 70);
    insert.run(sender, 'Luna Mar', '', 60, 10);
    insert.run(outsider, 'Luna Pública', '', 7, 53);
    insert.run(otherOutsider, 'Otra Persona', '', 40, 10);
    insert.run(archived, 'Persona Archivada', '', 0, 1);
    insert.run('44118888@c.us', 'Nombre Legacy', '', 5, 0);
    insert.run('44112223@s.whatsapp.net', '', '', 2, 0);
    db.prepare('INSERT INTO whatsapp_name_aliases (lid, phone) VALUES (?, ?)').run(archivedLid, archived);
    insert.run('44115555@s.whatsapp.net', 'Saldo cero', '', 0, 0);
    const balances = () => db.prepare('SELECT jid, yen, bank FROM users ORDER BY jid').all();
    const before = balances();

    async function run(chat, command, limit, sock = {}) {
        let sent;
        const isGroup = chat === group;
        const msg = {
            from: chat, chat, isGroup, sender, key: { remoteJid: chat },
            reply(text) { sent = { text }; }
        };
        sock.groupMetadata = async () => ({ participants });
        sock.sendMessage = async (jid, message) => {
            assert.equal(jid, chat);
            sent = message;
        };
        await balance(sock, msg, {
            command, args: [String(limit)], participants: isGroup ? participants : [],
            groupMetadata: isGroup ? { participants } : null
        });
        assert.equal(typeof sent?.text, 'string');
        const content = await generateWAMessageContent(sent, {});
        const wire = proto.Message.decode(proto.Message.encode(content).finish());
        const text = wire.extendedTextMessage?.text ?? wire.conversation;
        const mentions = wire.extendedTextMessage?.contextInfo?.mentionedJid ?? [];
        const rows = text.split('\n').filter(line => /^\d+\./u.test(line));
        return { text, mentions, rows };
    }

    const board = await run(group, 'baltop', 10);
    assert.deepEqual(board.rows.map(line => line.match(/¥(\d+)\s*$/u)?.[1]), ['90', '80', '70', '60', '50', '5', '2', '1']);
    assert.match(board.rows[0], /^\d+\. \*@ana\.arte\*/u);
    assert.doesNotMatch(board.rows[0], /@98883333/u);
    assert.match(board.rows[1], /^\d+\. \*Quiet Ana\*/u);
    assert.match(board.rows[2], /Luna Mar/u);
    assert.match(board.rows[5], /^\d+\. \*Nombre Legacy\*/u);
    assert.match(board.rows[6], /^\d+\. \*44112223\*/u);
    assert.match(board.rows[7], /^\d+\. \*Persona Archivada\*/u);
    assert.deepEqual(board.mentions, []);
    assert.match(board.rows[3], /Luna Pública/u);
    assert.match(board.rows[4], /Otra Persona/u);
    assert.doesNotMatch(board.text, /98882222|44114444|@s\.whatsapp\.net/u);

    await t.test('prefers a public username over a saved name', async () => {
        const queried = [];
        const sock = {
            async executeUSyncQuery(query) {
                queried.push(...query.users.map(user => user.id));
                return { list: [{ id: quiet, username: 'quiet.ana' }] };
            }
        };
        const named = await run(group, 'baltop', 10, sock);
        assert.ok(queried.includes(quiet));
        assert.match(named.rows[1], /^\d+\. \*@quiet\.ana\*/u);
        assert.doesNotMatch(named.rows[1], /Quiet Ana|@98882222/u);
        assert.deepEqual(named.mentions, []);
    });

    assert.equal((await run(group, 'eboard', 2)).rows.length, 2);
    const direct = await run(sender, 'economyboard', 10);
    assert.equal(direct.rows.length, 8);
    assert.deepEqual(direct.mentions, []);

    await t.test('uses public directory handles for outsiders and reuses known identities', async () => {
        const queried = [];
        const sock = {
            async executeUSyncQuery(query) {
                queried.push(...query.users.map(user => user.id));
                return { list: [
                    { id: outsider, username: 'luna.publica' },
                    { id: otherOutsider, username: '32344332' }
                ] };
            }
        };
        const first = await run(group, 'baltop', 10, sock);
        assert.ok(queried.includes(outsider) && queried.includes(otherOutsider));
        assert.ok(queried.includes(sender) && queried.includes(artist));
        assert.match(first.rows[3], /^\d+\. \*@luna\.publica\*/u);
        assert.match(first.rows[4], /Otra Persona/u);
        assert.doesNotMatch(first.rows[4], /32344332|44114444/u);
        assert.deepEqual(first.mentions, []);

        queried.length = 0;
        const again = await run(group, 'baltop', 10, sock);
        assert.match(again.rows[3], /^\d+\. \*@luna\.publica\*/u);
        assert.deepEqual(queried, []);
    });
    assert.deepEqual(balances(), before);

    await t.test('sends the ranking when the public directory is unavailable', async () => {
        const unreachable = '44117777@s.whatsapp.net';
        insert.run(unreachable, '', '', 90, 10);
        const queried = [];
        const sock = {
            async executeUSyncQuery(query) {
                queried.push(...query.users.map(user => user.id));
                throw new Error('Test directory unavailable');
            }
        };
        const offline = await run(group, 'baltop', 1, sock);
        assert.ok(queried.includes(unreachable));
        assert.equal(offline.rows.length, 1);
        assert.match(offline.rows[0], /¥100\s*$/u);
        assert.match(offline.rows[0], /^\d+\. \*44117777\*/u);
        assert.doesNotMatch(offline.text, /Usuario/u);
        assert.deepEqual(offline.mentions, []);
    });
});
