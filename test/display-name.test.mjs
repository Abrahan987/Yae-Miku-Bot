import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('WhatsApp usernames and display names', async t => {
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
    // This is the table layout used before username support.
    db.exec('CREATE TABLE whatsapp_names (jid TEXT PRIMARY KEY, name TEXT NOT NULL)');
    db.prepare('INSERT INTO whatsapp_names VALUES (?, ?)').run('10000001@lid', 'Legacy Name');
    await database.loadDB();

    const { displayUserName, rememberMessageName, rememberSender, rememberContacts, rememberGroupParticipants, rememberHistory } =
        await import('../src/lib/display-name.ts');
    const phone = '12345678@s.whatsapp.net';
    const alias = '87654321@lid';
    const unrelatedLid = '12345678@lid';
    const group = '987654321@g.us';
    const msg = {
        sender: phone, pushName: 'Ana', from: group, isGroup: true,
        key: { remoteJid: group, participant: alias, participantAlt: phone, participantUsername: 'ana.luz' }
    };

    await t.test('prefers the real username across aliases and preserves it on partial contact updates', async () => {
        rememberSender(msg);
        rememberContacts([{ id: phone, notify: 'Ana María' }]);
        rememberMessageName('Ana', phone, alias);
        assert.equal(displayUserName(phone, msg), '@ana.luz');
        assert.equal(displayUserName(unrelatedLid, msg), 'Usuario');
        const fresh = await import('../src/lib/display-name.ts?empty-cache');
        assert.equal(fresh.displayUserName(alias), '@ana.luz');
        assert.equal(fresh.displayUserName('12345678:2@s.whatsapp.net'), '@ana.luz');
        assert.equal(fresh.displayUserName('10000001@lid'), 'Legacy Name');
    });

    await t.test('uses an unprefixed public name or Usuario if the handle is absent or numeric', () => {
        rememberMessageName('@Mar López', '22222222@lid');
        assert.equal(displayUserName('22222222@lid', msg), 'Mar López');
        rememberContacts([{ id: '33333333@lid', username: '32344332', notify: '@Luna' }]);
        assert.equal(displayUserName('33333333@lid', msg), 'Luna');
        for (const name of ['@32344332', '+12 345-678', unrelatedLid]) {
            assert.equal(displayUserName(unrelatedLid, msg, null, { name }), 'Usuario');
        }
    });

    await t.test('keeps usernames from contacts and group metadata attached to the correct person', () => {
        const contact = '44444444@lid';
        const member = '55555555@lid';
        rememberContacts([{ id: contact, username: 'luna.arte', name: 'Private phonebook label' }]);
        rememberGroupParticipants([{ id: member, username: 'otra.persona' }]);
        assert.equal(displayUserName(contact, msg), '@luna.arte');
        assert.equal(displayUserName(member, msg), '@otra.persona');
        rememberContacts([{ id: '66666666@lid', name: 'Private phonebook label' }]);
        assert.equal(displayUserName('66666666@lid', msg), 'Usuario');
    });

    await t.test('rotation, partial updates and explicit removal apply to both known contact addresses', async () => {
        const pn = '90909090@s.whatsapp.net';
        const lid = '80808080@lid';
        rememberContacts([{ id: pn, lid, username: 'luz.antes', notify: 'Luz' }]);
        assert.equal(displayUserName(lid), '@luz.antes');
        rememberContacts([{ id: pn, username: 'luz.ahora' }]);
        rememberContacts([{ id: lid, notify: '@Luz' }]);
        assert.equal(displayUserName(lid), '@luz.ahora');
        rememberContacts([{ id: lid, username: '' }]);
        const { lidCache } = await import('../src/lib/simple.ts');
        lidCache.delete('80808080');
        const fresh = await import('../src/lib/display-name.ts?after-rotation');
        assert.equal(fresh.displayUserName(lid), 'Luz');
        assert.equal(fresh.displayUserName(pn), 'Luz');
        rememberContacts([{ id: pn, verifiedName: 'Luz Oficial' }]);
        assert.equal(displayUserName(pn), 'Luz Oficial');
    });

    await t.test('uses the peer username in direct messages and never assigns an outgoing pushName to the peer', () => {
        const peer = '77777777@s.whatsapp.net';
        rememberSender({
            sender: peer, from: peer, pushName: 'Alex', isGroup: false,
            key: { remoteJid: peer, remoteJidUsername: 'alex.azul', fromMe: false }
        });
        assert.equal(displayUserName(peer), '@alex.azul');
        const other = '88888888@s.whatsapp.net';
        rememberSender({ sender: other, from: other, pushName: 'Yae', isGroup: false, key: { remoteJid: other, fromMe: true } });
        assert.equal(displayUserName(other), 'Usuario');
    });

    await t.test('uses public names from history, including authors of group messages, across verified aliases', async () => {
        const pn = '70000001@s.whatsapp.net';
        const lid = '81000001@lid';
        const historyAuthor = { remoteJid: group, participant: lid, fromMe: false };
        rememberHistory({
            lidPnMappings: [{ pn, lid }],
            contacts: [{ id: pn, name: 'Private address book' }],
            messages: [{ key: historyAuthor, pushName: 'Alba' }]
        });
        const fresh = await import('../src/lib/display-name.ts?history-names');
        assert.equal(fresh.displayUserName(pn), 'Alba');
        assert.equal(fresh.displayUserName(lid), 'Alba');
        assert.equal(fresh.displayUserName('81000001@s.whatsapp.net'), 'Usuario');
        rememberSender({ key: { remoteJid: pn }, verifiedBizName: 'Alba Arte' });
        rememberHistory({ messages: [{ key: historyAuthor, pushName: 'Nombre anterior' }] });
        rememberContacts([{ id: lid, notify: 'Nombre anterior' }], 'update');
        assert.equal(fresh.displayUserName(lid), 'Alba Arte');
        assert.equal(fresh.displayUserName(pn), 'Alba Arte');
    });

    await t.test('skips outgoing and broadcast messages and preserves a removed username during history import', () => {
        const id = '70000002@lid';
        rememberContacts([{ id, username: 'luz.arte', notify: 'Luz' }]);
        rememberContacts([{ id, username: '' }]);
        rememberHistory({ contacts: [{ id, username: 'luz.antes', notify: 'Luz vieja' }], messages: [
            { key: { remoteJid: '70000003@lid', fromMe: true }, pushName: 'Yae' },
            { key: { remoteJid: 'status@broadcast', participant: '70000004@lid' }, pushName: 'Sin autor de chat' }
        ] });
        assert.equal(displayUserName(id), 'Luz');
        assert.equal(displayUserName('70000003@lid'), 'Usuario');
        assert.equal(displayUserName('70000004@lid'), 'Usuario');
    });

    await t.test('tagall sends one native inline mention per participant even without a public name', async () => {
        const { default: tagall } = await import('../src/plugins/tagall.ts');
        rememberSender(msg);
        rememberMessageName('@Mar López', '22222222@lid');
        const participants = [{ id: alias }, { id: '22222222@lid' }, { id: unrelatedLid }];
        let sent;
        const sock = {
            groupMetadata: async () => ({ participants }),
            sendMessage: async (_to, message) => { sent = message; }
        };
        await tagall(sock, msg, { args: [] });
        const { generateWAMessageContent, proto } = await import('baileys');
        const content = await generateWAMessageContent(sent, {});
        const wire = proto.Message.decode(proto.Message.encode(content).finish()).extendedTextMessage;
        assert.match(wire.text, /> @87654321\n> @22222222\n> @12345678\n/u);
        assert.doesNotMatch(wire.text, /Usuario/);
        assert.deepEqual(wire.contextInfo.mentionedJid, participants.map(p => p.id));
    });
});
