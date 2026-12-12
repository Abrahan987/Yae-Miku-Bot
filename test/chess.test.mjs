import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Chess } from 'chess.js';

test('chess challenge accepts interactive move selections and enforces turns', async t => {
    const previous = process.cwd();
    const dir = mkdtempSync(join(tmpdir(), 'yae-chess-'));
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
    const { default: chessCommand } = await import('../src/plugins/chess.ts');
    const chat = '789123@g.us';
    const white = '44119911@s.whatsapp.net';
    const black = '44112222@s.whatsapp.net';
    const relayed = [];
    const sent = [];
    const sock = {
        user: { id: '44999999@s.whatsapp.net' },
        async relayMessage(_chat, message) {
            relayed.push(message);
        },
        async sendMessage(_chat, content) {
            sent.push(content);
        }
    };

    async function run(sender, args, mentionedJid = []) {
        const replies = [];
        const msg = {
            from: chat,
            chat,
            sender,
            isGroup: true,
            mentionedJid,
            key: { remoteJid: chat, participant: sender, id: `test-${Date.now()}`, fromMe: false },
            message: { conversation: 'chess test' },
            async reply(text) {
                replies.push(text);
            }
        };
        await chessCommand(sock, msg, { args, command: 'chess' });
        return replies;
    }

    await run(white, [], [black]);
    let game = db.prepare('SELECT * FROM yae_chess_games WHERE chat = ?').get(chat);
    assert.equal(game.status, 'pending');
    assert.equal(relayed.length, 1);
    const inviteRows = relayed[0].listMessage.sections[0].rows;
    assert.match(inviteRows[0].rowId, /^\.chess accept /u);
    assert.match(inviteRows[1].rowId, /^\.chess reject /u);

    await run(black, ['accept', game.id]);
    game = db.prepare('SELECT * FROM yae_chess_games WHERE chat = ?').get(chat);
    assert.equal(game.status, 'active');
    assert.equal(relayed.length, 2);
    const boardRows = relayed[1].listMessage.sections[0].rows;
    assert.ok(boardRows.some(row => row.rowId.startsWith(`.chess play `)));
    assert.ok(boardRows.some(row => row.rowId.startsWith(`.chess moves 2 `)));

    const wrongTurn = await run(black, ['e7e5']);
    assert.match(wrongTurn[0], /Aún no es tu turno/u);
    const staleButton = await run(white, ['resign', 'old-game-id']);
    assert.match(staleButton[0], /partida anterior/u);
    assert.ok(db.prepare('SELECT * FROM yae_chess_games WHERE chat = ?').get(chat));

    await run(white, ['moves', '2', game.id]);
    const secondPage = relayed[2].listMessage.sections[0].rows;
    const e4Button = secondPage.find(row => row.rowId.includes('play e2e4'));
    assert.ok(e4Button);
    await run(white, ['play', ...e4Button.rowId.split(' ').slice(2)]);
    game = db.prepare('SELECT * FROM yae_chess_games WHERE chat = ?').get(chat);
    assert.equal(new Chess(game.fen).turn(), 'b');
    assert.equal(relayed.length, 4);

    await run(black, ['e7e5']);
    game = db.prepare('SELECT * FROM yae_chess_games WHERE chat = ?').get(chat);
    assert.equal(new Chess(game.fen).turn(), 'w');

    const resignation = await run(white, ['resign', game.id]);
    assert.equal(db.prepare('SELECT * FROM yae_chess_games WHERE chat = ?').get(chat), undefined);
    assert.match(resignation[0], /se rindió/u);
});
