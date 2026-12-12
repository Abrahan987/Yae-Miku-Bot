import { randomUUID } from 'node:crypto';
import { Chess } from 'chess.js';
import { nativeIds, nativeTag } from '../lib/mentions.ts';
import { sendInteractiveList } from '../lib/interactive.ts';
import { db } from '../lib/database.ts';
import { displayUserName } from '../lib/display-name.ts';

export const command = ['chess', 'ajedrez'];
export const category = 'diversion';
export const description = 'Juega ajedrez contra otra persona con jugadas interactivas.';
export const needsGroupMetadata = false;

type GameStatus = 'pending' | 'active';

type ChessGame = {
    bot: string;
    chat: string;
    id: string;
    white: string;
    black: string;
    fen: string;
    status: GameStatus;
    expires: number;
};

const INVITE_TTL = 2 * 60_000;
const TURN_TTL = 15 * 60_000;
const PAGE_SIZE = 7;

db.exec(`
    CREATE TABLE IF NOT EXISTS yae_chess_games (
        bot TEXT NOT NULL,
        chat TEXT NOT NULL,
        id TEXT NOT NULL,
        white TEXT NOT NULL,
        black TEXT NOT NULL,
        fen TEXT NOT NULL,
        status TEXT NOT NULL,
        expires INTEGER NOT NULL,
        PRIMARY KEY (bot, chat)
    )
`);

function getPrefix(): string {
    const value = global.prefix;
    if (Array.isArray(value)) return value.find((prefix: string) => prefix) || '.';
    return typeof value === 'string' && value ? value : '.';
}

function getBotId(sock: any): string {
    return String(sock.user?.id || 'main').replace(/:\d+(?=@)/, '');
}

function cleanJid(value: unknown): string {
    return typeof value === 'string' ? value.replace(/:\d+(?=@)/, '') : '';
}

function getGame(bot: string, chat: string): ChessGame | undefined {
    return db.prepare(`
        SELECT bot, chat, id, white, black, fen, status, expires
        FROM yae_chess_games
        WHERE bot = ? AND chat = ?
    `).get(bot, chat) as ChessGame | undefined;
}

function saveGame(game: ChessGame): void {
    db.prepare(`
        INSERT INTO yae_chess_games (bot, chat, id, white, black, fen, status, expires)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(bot, chat) DO UPDATE SET
            id = excluded.id,
            white = excluded.white,
            black = excluded.black,
            fen = excluded.fen,
            status = excluded.status,
            expires = excluded.expires
    `).run(game.bot, game.chat, game.id, game.white, game.black, game.fen, game.status, game.expires);
}

function removeGame(game: ChessGame): void {
    db.prepare('DELETE FROM yae_chess_games WHERE bot = ? AND chat = ? AND id = ?')
        .run(game.bot, game.chat, game.id);
}

function playerName(jid: string, msg: any, sock: any): string {
    return displayUserName(jid, msg, sock);
}

function renderBoard(chess: Chess): string {
    const symbols: Record<string, string> = {
        wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔',
        bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚'
    };
    const rows = chess.board().map((rank, index) =>
        `${8 - index}  ${rank.map(piece => piece ? symbols[`${piece.color}${piece.type}`] : '·').join('  ')}`
    );
    return `${rows.join('\n')}\n\n   a  b  c  d  e  f  g  h`;
}

function getLegalMoves(chess: Chess) {
    return chess.moves({ verbose: true });
}

function moveCode(move: { from: string; to: string; promotion?: string }): string {
    return `${move.from}${move.to}${move.promotion || ''}`;
}

function helpText(prefix: string): string {
    return (
        `♟ *AJEDREZ*\n\n` +
        `• Reta a alguien: *${prefix}chess @usuario*\n` +
        `• Mueve piezas: *${prefix}chess e2e4* o usa la lista interactiva\n` +
        `• Ver jugadas: *${prefix}chess moves 1*\n` +
        `• Rendirse: *${prefix}chess resign*\n` +
        `• Cancelar reto: *${prefix}chess reject*`
    );
}

async function sendInteractive(
    sock: any,
    msg: any,
    chat: string,
    title: string,
    description: string,
    rows: Array<{ title: string; description?: string; id: string }>,
    fallback: string,
    mentions: string[] = []
): Promise<void> {
    try {
        await sendInteractiveList(sock, chat, {
            title,
            description,
            footer: '🍓 Yae Miku • Ajedrez',
            buttonText: 'Elegir',
            mentions,
            sections: [{ title: '♟ OPCIONES', rows }]
        }, msg);
    } catch (error) {
        console.error('[CHESS INTERACTIVE ERROR]', error);
        await sock.sendMessage(chat, { text: `${description}\n\n${fallback}`, mentions }, { quoted: msg });
    }
}

async function sendBoard(
    sock: any,
    msg: any,
    game: ChessGame,
    page = 1,
    lastMove = ''
): Promise<void> {
    const chess = new Chess(game.fen);
    const legalMoves = getLegalMoves(chess);
    const totalPages = Math.max(1, Math.ceil(legalMoves.length / PAGE_SIZE));
    const currentPage = Math.max(1, Math.min(page, totalPages));
    const start = (currentPage - 1) * PAGE_SIZE;
    const prefix = getPrefix();
    const turnJid = chess.turn() === 'w' ? game.white : game.black;
    const turn = playerName(turnJid, msg, sock);
    const check = chess.isCheck() ? '\n\n⚠️ *Jaque*' : '';
    const lastMoveText = lastMove ? `\nÚltima jugada: *${lastMove}*` : '';
    const description =
        `♟ *YAE CHESS*\n\n` +
        `⚪ ${playerName(game.white, msg, sock)}\n` +
        `⚫ ${playerName(game.black, msg, sock)}\n` +
        `\n${renderBoard(chess)}\n\n` +
        `Turno de: *${turn}*${check}${lastMoveText}\n` +
        `Página ${currentPage}/${totalPages}`;
    const rows = legalMoves.slice(start, start + PAGE_SIZE).map(move => ({
        title: `${move.from} → ${move.to}${move.promotion ? ` = ${move.promotion.toUpperCase()}` : ''}`,
        description: move.san,
        id: `${prefix}chess play ${moveCode(move)} ${game.id}`
    }));

    if (currentPage > 1) {
        rows.push({
            title: '← Jugadas anteriores',
            description: `Página ${currentPage - 1}`,
            id: `${prefix}chess moves ${currentPage - 1} ${game.id}`
        });
    }
    if (currentPage < totalPages) {
        rows.push({
            title: 'Más jugadas →',
            description: `Página ${currentPage + 1}`,
            id: `${prefix}chess moves ${currentPage + 1} ${game.id}`
        });
    }
    rows.push({
        title: 'Rendirse',
        description: 'Terminar esta partida',
        id: `${prefix}chess resign ${game.id}`
    });

    await sendInteractive(
        sock,
        msg,
        game.chat,
        '♟ YAE CHESS',
        description,
        rows,
        `Jugada: ${prefix}chess e2e4`,
        nativeIds([game.white, game.black], game.chat, sock, msg)
    );
}

function resultText(chess: Chess, game: ChessGame): string {
    if (chess.isCheckmate()) {
        const winner = chess.turn() === 'w' ? game.black : game.white;
        return `♚ *Jaque mate.* Gana ${playerName(winner, null, null)}.`;
    }
    if (chess.isStalemate()) return '🤝 *Tablas por ahogado.*';
    if (chess.isDraw()) return '🤝 *La partida terminó en tablas.*';
    return '';
}

function parseMove(chess: Chess, input: string) {
    const coordinate = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/i.exec(input);
    if (coordinate) {
        return chess.move({
            from: coordinate[1].toLowerCase(),
            to: coordinate[2].toLowerCase(),
            ...(coordinate[3] ? { promotion: coordinate[3].toLowerCase() } : {})
        });
    }
    return chess.move(input);
}

export default async function (sock: any, msg: any, extra: any) {
    const chat = msg.from || msg.chat;
    const sender = cleanJid(msg.sender);
    const bot = getBotId(sock);
    const prefix = getPrefix();
    const args: string[] = Array.isArray(extra?.args) ? extra.args : [];
    const action = String(args[0] || '').toLowerCase();
    const game = getGame(bot, chat);

    if (game && game.expires <= Date.now()) {
        removeGame(game);
        await msg.reply('⌛ La partida o el reto de ajedrez expiró. Inicia otra con .chess @usuario.');
        return;
    }

    if (action === 'help' || action === 'ayuda') {
        return msg.reply(helpText(prefix));
    }

    if (action === 'reject' || action === 'rechazar') {
        if (!game || game.status !== 'pending') return msg.reply('🍥 No hay un reto pendiente.');
        if (args[1] && args[1] !== game.id) return msg.reply('🍥 Ese botón pertenece a un reto anterior.');
        if (sender !== game.black) return msg.reply('🍥 Solo la persona retada puede rechazarlo.');
        removeGame(game);
        return msg.reply('🍓 Reto de ajedrez rechazado.');
    }

    if (action === 'accept' || action === 'aceptar') {
        if (!game || game.status !== 'pending') return msg.reply('🍥 No hay un reto pendiente.');
        if (sender !== game.black) return msg.reply('🍥 Solo la persona retada puede aceptar.');
        if (args[1] && args[1] !== game.id) return msg.reply('🍥 Ese botón pertenece a un reto anterior.');
        game.status = 'active';
        game.fen = new Chess().fen();
        game.expires = Date.now() + TURN_TTL;
        saveGame(game);
        return sendBoard(sock, msg, game);
    }

    if (action === 'resign' || action === 'rendirse') {
        if (!game || game.status !== 'active') return msg.reply('🍥 No hay una partida activa.');
        if (args[1] && args[1] !== game.id) return msg.reply('🍥 Ese botón pertenece a una partida anterior.');
        if (sender !== game.white && sender !== game.black) return msg.reply('🍥 Solo quienes juegan pueden rendirse.');
        const winner = sender === game.white ? game.black : game.white;
        removeGame(game);
        return msg.reply(`🏳️ ${playerName(sender, msg, sock)} se rindió. Gana ${playerName(winner, msg, sock)}.`);
    }

    if (action === 'moves' || action === 'jugadas') {
        if (!game || game.status !== 'active') return msg.reply('🍥 No hay una partida activa.');
        if (args[2] && args[2] !== game.id) return msg.reply('🍥 Ese botón pertenece a una partida anterior.');
        return sendBoard(sock, msg, game, Number.parseInt(args[1], 10) || 1);
    }

    if (game?.status === 'pending') {
        return msg.reply('🍥 Hay un reto pendiente. La persona retada puede aceptar o rechazarlo.');
    }

    if (game?.status === 'active') {
        const chess = new Chess(game.fen);
        if (sender !== game.white && sender !== game.black) return msg.reply('🍥 Esta partida es entre otras dos personas.');
        if ((chess.turn() === 'w' ? game.white : game.black) !== sender) {
            return msg.reply('⏳ Aún no es tu turno.');
        }

        const input = action === 'play' ? args[1] : args[0];
        const gameId = action === 'play' ? args[2] : undefined;
        if (gameId && gameId !== game.id) return msg.reply('🍥 Ese botón pertenece a una partida anterior.');
        if (!input) return sendBoard(sock, msg, game);

        let move;
        try {
            move = parseMove(chess, input);
        } catch {
            return msg.reply(`🍥 Jugada inválida. Usa una opción de la lista o escribe ${prefix}chess e2e4.`);
        }

        const result = resultText(chess, game);
        if (result) {
            removeGame(game);
            return sock.sendMessage(chat, {
                text: `${renderBoard(chess)}\n\n${result}`,
                mentions: nativeIds([game.white, game.black], chat, sock, msg)
            }, { quoted: msg });
        }

        game.fen = chess.fen();
        game.expires = Date.now() + TURN_TTL;
        saveGame(game);
        return sendBoard(sock, msg, game, 1, move.san);
    }

    const mentioned = [
        ...(Array.isArray(msg.mentionedJid) ? msg.mentionedJid : []),
        ...(Array.isArray(msg.mentionedJidRaw) ? msg.mentionedJidRaw : [])
    ].map(cleanJid).find(jid => jid && jid !== sender);
    if (!mentioned) return msg.reply(helpText(prefix));
    if (mentioned === cleanJid(sock.user?.id) || mentioned === cleanJid(sock.user?.lid)) {
        return msg.reply('🍥 No puedes jugar contra el bot en esta versión.');
    }

    const newGame: ChessGame = {
        bot,
        chat,
        id: randomUUID(),
        white: sender,
        black: mentioned,
        fen: new Chess().fen(),
        status: 'pending',
        expires: Date.now() + INVITE_TTL
    };
    saveGame(newGame);

    const challenge = (
        `♟ *RETO DE AJEDREZ*\n\n` +
        `⚪ ${nativeTag(sender, chat, sock, msg)} reta a ${nativeTag(mentioned, chat, sock, msg)}.\n` +
        `Tienes 2 minutos para responder.`
    );
    return sendInteractive(
        sock,
        msg,
        chat,
        '♟ Reto de ajedrez',
        challenge,
        [
            { title: 'Aceptar', description: 'Comenzar la partida', id: `${prefix}chess accept ${newGame.id}` },
            { title: 'Rechazar', description: 'Cancelar el reto', id: `${prefix}chess reject ${newGame.id}` }
        ],
        `${prefix}chess accept / ${prefix}chess reject`,
        nativeIds([sender, mentioned], chat, sock, msg)
    );
}
