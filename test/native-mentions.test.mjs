import assert from 'node:assert/strict';
import test from 'node:test';
import { generateWAMessageContent, proto } from 'baileys';
import { createMentions, rememberMentionAddresses, setMentionRosterSource } from '../src/lib/mentions.ts';

const chat = '1122@g.us';
const phone = '123456789@s.whatsapp.net';
const lid = '987654321@lid';
const unrelatedLid = '123456789@lid';

test('the caption token refers to the same group member as the serialized mentionedJid', async () => {
    const members = [{ id: lid, phoneNumber: phone }, { id: unrelatedLid }];
    const tags = createMentions(chat, {}, undefined, members);
    const file = proto.Message.encode({ videoMessage: { mimetype: 'video/mp4' } }).finish();
    const content = await generateWAMessageContent({
        video: { url: 'https://example.invalid/clip.mp4' }, caption: tags.tag(phone),
        mentions: tags.ids([phone, lid])
    }, { mediaCache: { get: async () => file } });
    const wire = proto.Message.decode(proto.Message.encode(content).finish()).videoMessage;
    assert.equal(wire.caption, '@987654321');
    assert.deepEqual(wire.contextInfo.mentionedJid, [lid]);
    assert.deepEqual(tags.ids([unrelatedLid]), [unrelatedLid]);
});

test('quoted and delayed mentions use confirmed group addresses, isolated per socket and chat', () => {
    const sock = {};
    const msg = { from: chat, isGroup: true, sender: phone, key: { participant: lid, participantAlt: phone } };
    rememberMentionAddresses(sock, msg);
    assert.deepEqual(createMentions(chat, sock).ids([phone]), [lid]);
    assert.deepEqual(createMentions('3344@g.us', sock).ids([phone]), [phone]);
    assert.deepEqual(createMentions(chat, {}).ids([phone]), [phone]);
    const quoted = { from: chat, quoted: { sender: phone, senderRaw: lid } };
    assert.equal(createMentions(chat, {}, quoted).tag(phone), '@987654321');

    // A current roster takes priority if the group's addressing mode changes.
    setMentionRosterSource(sock, () => [{ id: phone, lid }]);
    const tags = createMentions(chat, sock);
    assert.deepEqual(tags.ids([lid, phone]), [phone]);
    assert.equal(tags.tag(lid), '@123456789');
});
