import { DatabaseSync, type StatementSync } from 'node:sqlite';
import path from 'node:path';
import { lidCache, decodeJid, UserJid } from './simple.ts';

const dbPath = path.resolve(process.cwd(), 'database.sqlite');
const db = new DatabaseSync(dbPath);
let settingSelect: StatementSync | undefined;
let groupSelect: StatementSync | undefined;
let groupInsert: StatementSync | undefined;
let messageCountUpsert: StatementSync | undefined;
let primarySelect: StatementSync | undefined;
let restrictionSelect: StatementSync | undefined;
let restrictionDelete: StatementSync | undefined;
const mutedUserSelects = new Map<number, StatementSync>();

export async function loadDB() {
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 5000;
        PRAGMA synchronous = NORMAL;
        PRAGMA temp_store = MEMORY;
        PRAGMA cache_size = -20000;

        CREATE TABLE IF NOT EXISTS users (
            jid TEXT PRIMARY KEY,
            name TEXT DEFAULT '',
            yen INTEGER DEFAULT 0,
            banned INTEGER DEFAULT 0,
            bank INTEGER DEFAULT 0,
            lid TEXT DEFAULT '',
            premium_until INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS whatsapp_names (
            jid TEXT PRIMARY KEY,
            name TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS whatsapp_usernames (
            revision INTEGER PRIMARY KEY,
            jid TEXT NOT NULL UNIQUE,
            username TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS whatsapp_name_aliases (
            lid TEXT PRIMARY KEY,
            phone TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_whatsapp_name_phone ON whatsapp_name_aliases (phone);

        CREATE TABLE IF NOT EXISTS groups (
            jid TEXT PRIMARY KEY,
            welcome INTEGER DEFAULT 0,
            mute INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS welcomes (
            groupJid TEXT PRIMARY KEY,
            enabled INTEGER DEFAULT 0,
            message TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS bot_settings (
            key TEXT PRIMARY KEY,
            value TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS bot_stats (
            key TEXT PRIMARY KEY,
            value INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS warnings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            groupJid TEXT NOT NULL,
            userJid TEXT NOT NULL,
            count INTEGER DEFAULT 0,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(groupJid, userJid)
        );

        CREATE TABLE IF NOT EXISTS group_muted_users (
            groupJid TEXT NOT NULL,
            userJid TEXT NOT NULL,
            PRIMARY KEY (groupJid, userJid)
        );

        CREATE TABLE IF NOT EXISTS group_restrictions (
            groupJid TEXT PRIMARY KEY,
            reason TEXT NOT NULL,
            restricted_by TEXT NOT NULL,
            until_time INTEGER DEFAULT 0,
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS message_stats (
            groupJid TEXT NOT NULL,
            userJid TEXT NOT NULL,
            message_count INTEGER DEFAULT 0,
            PRIMARY KEY (groupJid, userJid)
        );

        CREATE TABLE IF NOT EXISTS economy_cooldowns (
            userJid TEXT NOT NULL,
            action TEXT NOT NULL,
            until_time INTEGER DEFAULT 0,
            PRIMARY KEY (userJid, action)
        );

        CREATE TABLE IF NOT EXISTS group_primary (
            groupJid TEXT PRIMARY KEY,
            botNumber TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subbot_config (
            phone TEXT PRIMARY KEY,
            name TEXT DEFAULT NULL,
            banner TEXT DEFAULT NULL,
            owner_jid TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_users_economy ON users (yen DESC, bank DESC);
        CREATE INDEX IF NOT EXISTS idx_economy_cooldowns_user ON economy_cooldowns (userJid, action);
    `);

    migrateUsers();
    applyPrefixSettings();
}

const LID_RE = /^([^@:]+)(?::\d+)?@lid$/;
const USER_TABLES = ['warnings', 'message_stats', 'economy_cooldowns', 'gacha_claims', 'gacha_users', 'gacha_profile'];

export function getSetting(key: string): string | null {
    const row = (settingSelect ??= db.prepare('SELECT value FROM bot_settings WHERE key = ?')).get(key) as any;
    return row ? String(row.value) : null;
}

export function setSetting(key: string, value: string): void {
    db.prepare('INSERT INTO bot_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function deleteSetting(key: string): void {
    db.prepare('DELETE FROM bot_settings WHERE key = ?').run(key);
}

export function applyPrefixSettings(): void {
    const saved = getSetting('prefix');
    if (saved) {
        try {
            const list = JSON.parse(saved);
            if (Array.isArray(list) && list.length) (global as any).prefix = list;
        } catch {}
    }
    (global as any).noPrefix = getSetting('noprefix') === '1';
}

function migrateUsers(): void {
    const cols = (db.prepare('PRAGMA table_info(users)').all() as any[]).map((c) => c.name);
    if (!cols.includes('bank')) db.exec('ALTER TABLE users ADD COLUMN bank INTEGER DEFAULT 0');
    if (!cols.includes('lid')) db.exec("ALTER TABLE users ADD COLUMN lid TEXT DEFAULT ''");
    if (!cols.includes('premium_until')) db.exec('ALTER TABLE users ADD COLUMN premium_until INTEGER DEFAULT 0');
    db.exec('CREATE INDEX IF NOT EXISTS idx_users_lid ON users (lid)');

    const lidRows = db.prepare("SELECT jid FROM users WHERE jid LIKE '%@lid'").all() as any[];
    for (const row of lidRows) {
        try {
            const id = resolveUserIdentity(row.jid);
            if (id.jid !== row.jid) absorbUser(row.jid, id.jid, id.lid);
        } catch (error) {
            console.error('[USERS MIGRATE]', row.jid, error);
        }
    }
}

function reverseLid(phoneJid: string): string {
    for (const [lid, pn] of lidCache) {
        if (pn === phoneJid) return `${lid}@lid`;
    }
    return '';
}

export function resolveUserIdentity(jid: string): { jid: string; lid: string } {
    const clean = decodeJid(String(jid || ''));
    const m = clean.match(LID_RE);

    if (m) {
        const lid = `${m[1]}@lid`;
        let phone = '';
        try { phone = UserJid(null, '', lid); } catch {}
        if (phone.endsWith('@s.whatsapp.net')) return { jid: phone, lid };

        const row = db.prepare("SELECT jid FROM users WHERE lid = ? ORDER BY jid LIKE '%@lid' LIMIT 1").get(lid) as any;
        return { jid: row?.jid || lid, lid };
    }

    return { jid: clean, lid: '' };
}

function absorbUser(from: string, to: string, lid: string): void {
    if (from === to) return;
    const src = db.prepare('SELECT * FROM users WHERE jid = ?').get(from) as any;
    if (!src) return;
    const dst = db.prepare('SELECT * FROM users WHERE jid = ?').get(to) as any;

    db.exec('SAVEPOINT absorb_user');
    try {
        if (!dst) {
            db.prepare('INSERT INTO users (jid, name, yen, bank, banned, lid, premium_until) VALUES (?, ?, ?, ?, ?, ?, ?)')
                .run(to, src.name || '', src.yen || 0, src.bank || 0, src.banned || 0, lid || src.lid || '', src.premium_until || 0);
        } else {
            db.prepare('UPDATE users SET name = ?, yen = ?, bank = ?, banned = ?, lid = ?, premium_until = ? WHERE jid = ?').run(
                dst.name || src.name || '',
                (dst.yen || 0) + (src.yen || 0),
                (dst.bank || 0) + (src.bank || 0),
                Math.max(dst.banned || 0, src.banned || 0),
                dst.lid || lid || src.lid || '',
                Math.max(dst.premium_until || 0, src.premium_until || 0),
                to
            );
        }
        db.prepare('DELETE FROM users WHERE jid = ?').run(from);

        for (const table of USER_TABLES) {
            try {
                if (table === 'message_stats') {
                    const rows = db.prepare('SELECT groupJid, message_count FROM message_stats WHERE userJid = ?').all(from) as any[];
                    for (const r of rows) {
                        db.prepare(`
                            INSERT INTO message_stats (groupJid, userJid, message_count) VALUES (?, ?, ?)
                            ON CONFLICT(groupJid, userJid) DO UPDATE SET message_count = message_count + excluded.message_count
                        `).run(r.groupJid, to, r.message_count || 0);
                    }
                    db.prepare('DELETE FROM message_stats WHERE userJid = ?').run(from);
                    continue;
                }
                db.prepare(`UPDATE OR IGNORE ${table} SET userJid = ? WHERE userJid = ?`).run(to, from);
                db.prepare(`DELETE FROM ${table} WHERE userJid = ?`).run(from);
            } catch {}
        }

        db.exec('RELEASE absorb_user');
    } catch (error) {
        db.exec('ROLLBACK TO absorb_user');
        db.exec('RELEASE absorb_user');
        throw error;
    }
}

export function getUser(jid: string) {
    const id = resolveUserIdentity(jid);
    const select = db.prepare(`
        SELECT jid, name, CAST(yen AS REAL) AS yen, banned,
            CAST(bank AS REAL) AS bank, lid, premium_until
        FROM users
        WHERE jid = ?
    `);

    if (id.lid && id.lid !== id.jid && select.get(id.lid)) {
        try { absorbUser(id.lid, id.jid, id.lid); } catch (error) { console.error('[USER MERGE]', id.lid, error); }
    }

    let user = select.get(id.jid) as any;
    const lid = id.lid || (id.jid.endsWith('@s.whatsapp.net') && !user?.lid ? reverseLid(id.jid) : '');

    if (!user) {
        db.prepare('INSERT INTO users (jid, lid) VALUES (?, ?)').run(id.jid, lid);
        user = { jid: id.jid, name: '', yen: 0, banned: 0, bank: 0, lid, premium_until: 0 };
    } else if (lid && !user.lid) {
        db.prepare('UPDATE users SET lid = ? WHERE jid = ?').run(lid, id.jid);
        user.lid = lid;
    }

    return user;
}

export function getUserBalance(jid: string) {
    const id = resolveUserIdentity(jid);
    const selectBalance = db.prepare(`
        SELECT jid, name, CAST(yen AS TEXT) AS yen, CAST(bank AS TEXT) AS bank
        FROM users
        WHERE jid = ?
    `);
    let user = selectBalance.get(id.jid) as any;
    if (!user && id.lid && id.lid !== id.jid) {
        user = selectBalance.get(id.lid) as any;
    }

    if (!user) {
        const created = getUser(jid);
        user = { ...created, yen: String(created.yen || 0), bank: String(created.bank || 0) };
    }

    return user;
}

type UserBalanceField = 'yen' | 'bank';

export function adjustUserBalance(jid: string, field: UserBalanceField, delta: number): bigint {
    if (!Number.isSafeInteger(delta)) throw new Error('El cambio del saldo debe ser un entero seguro.');

    const user = getUserBalance(jid);
    const current = BigInt(user[field] || 0);
    const next = current + BigInt(delta);
    const max = 9223372036854775807n;
    if (next < 0n || next > max) throw new Error('El saldo resultante está fuera del rango permitido.');

    db.prepare(`UPDATE users SET ${field} = ? WHERE jid = ?`).run(next, user.jid);
    return next;
}

export function updateUser(
    jid: string,
    data: Partial<{
        name: string;
        yen: number;
        bank: number;
        banned: number;
        lid: string;
        premium_until: number;
    }>
) {
    const user = getUser(jid);
    const updated = { ...user, ...data };
    const fields: (keyof typeof data)[] = ['name', 'yen', 'bank', 'banned', 'lid', 'premium_until'];
    const changed = fields.filter((field) => data[field] !== undefined);
    if (changed.length) {
        db.prepare(`
            UPDATE users
            SET ${changed.map((field) => `${field} = ?`).join(', ')}
            WHERE jid = ?
        `).run(...changed.map((field) => data[field]), user.jid);
    }

    return updated;
}

export function getGroup(jid: string) {
    const stmt = groupSelect ??= db.prepare('SELECT * FROM groups WHERE jid = ?');
    let group = stmt.get(jid) as any;

    if (!group) {
        (groupInsert ??= db.prepare('INSERT INTO groups (jid) VALUES (?)')).run(jid);

        group = {
            jid,
            welcome: 0,
            mute: 0
        };
    }

    return group;
}

export function isBotMuted(sock: any, groupJid: string): boolean {
    if (!sock?.subbotPhone) return Number(getGroup(groupJid).mute) === 1;
    return getSetting(`bot_mute:subbot:${String(sock.subbotPhone).replace(/\D/g, '')}:${groupJid}`) === '1';
}

export function setBotMuted(sock: any, groupJid: string, muted: boolean): void {
    if (!sock?.subbotPhone) {
        db.prepare('UPDATE groups SET mute = ? WHERE jid = ?').run(muted ? 1 : 0, groupJid);
        return;
    }
    setSetting(
        `bot_mute:subbot:${String(sock.subbotPhone).replace(/\D/g, '')}:${groupJid}`,
        muted ? '1' : '0'
    );
}

function privateModeSettingKey(sock: any): string {
    const phone = sock?.subbotPhone;
    return phone ? `private_mode:subbot:${phone}` : 'private_mode:main';
}

export function isPrivateModeEnabled(sock: any): boolean {
    return getSetting(privateModeSettingKey(sock)) === '1';
}

export function setPrivateMode(sock: any, enabled: boolean): void {
    setSetting(privateModeSettingKey(sock), enabled ? '1' : '0');
}

export function getPrimary(groupJid: string): string {
    const row = (primarySelect ??= db.prepare('SELECT botNumber FROM group_primary WHERE groupJid = ?'))
        .get(groupJid) as any;
    return row?.botNumber || '';
}

export function setPrimary(groupJid: string, botNumber: string): void {
    db.prepare(`
        INSERT INTO group_primary (groupJid, botNumber)
        VALUES (?, ?)
        ON CONFLICT(groupJid) DO UPDATE SET botNumber = excluded.botNumber
    `).run(groupJid, botNumber);
}

export function clearPrimary(groupJid: string): void {
    db.prepare('DELETE FROM group_primary WHERE groupJid = ?').run(groupJid);
}

export function incrementCommandCount() {
    db.exec(`
        INSERT INTO bot_stats (key, value)
        VALUES ('commands', 1)
        ON CONFLICT(key)
        DO UPDATE SET value = value + 1;
    `);

    const stmt = db.prepare(
        'SELECT value FROM bot_stats WHERE key = ?'
    );

    const res = stmt.get('commands') as any;

    return res ? res.value : 1;
}

export function incrementMessageCount(
    groupJid: string,
    userJid: string
) {
    if (!groupJid || !userJid) return;

    (messageCountUpsert ??= db.prepare(`
        INSERT INTO message_stats (
            groupJid,
            userJid,
            message_count
        )
        VALUES (?, ?, 1)
        ON CONFLICT(groupJid, userJid)
        DO UPDATE SET message_count = message_count + 1
    `)).run(groupJid, userJid);
}

function moderationUserIds(jids: string[]): string[] {
    const ids = new Set<string>();
    for (const jid of jids) {
        if (typeof jid !== 'string' || !jid) continue;
        const decoded = decodeJid(jid);
        if (!decoded.endsWith('@s.whatsapp.net') && !decoded.endsWith('@lid')) continue;
        ids.add(decoded);
        const identity = resolveUserIdentity(decoded);
        if (identity.jid) ids.add(identity.jid);
    }
    return [...ids];
}

export function setGroupUserMuted(groupJid: string, jids: string[], muted: boolean): void {
    if (!groupJid.endsWith('@g.us')) throw new Error('El mute solo se puede guardar para grupos.');
    const ids = moderationUserIds(jids);
    if (!ids.length) throw new Error('No se pudo identificar al usuario del grupo.');

    const insert = db.prepare('INSERT OR IGNORE INTO group_muted_users (groupJid, userJid) VALUES (?, ?)');
    const remove = db.prepare('DELETE FROM group_muted_users WHERE groupJid = ? AND userJid = ?');
    for (const id of ids) {
        if (muted) insert.run(groupJid, id);
        else remove.run(groupJid, id);
    }
}

export function isGroupUserMuted(groupJid: string, jids: string[]): boolean {
    if (!groupJid.endsWith('@g.us')) return false;
    const ids = moderationUserIds(jids);
    if (!ids.length) return false;
    let statement = mutedUserSelects.get(ids.length);
    if (!statement) {
        const placeholders = ids.map(() => '?').join(', ');
        statement = db.prepare(
            `SELECT 1 FROM group_muted_users WHERE groupJid = ? AND userJid IN (${placeholders}) LIMIT 1`
        );
        if (mutedUserSelects.size < 16) mutedUserSelects.set(ids.length, statement);
    }
    return Boolean(statement.get(groupJid, ...ids));
}

export function getGroupRestriction(groupJid: string): {
    groupJid: string;
    reason: string;
    restricted_by: string;
    until_time: number;
    created_at: number;
} | null {
    if (!groupJid.endsWith('@g.us')) return null;
    const row = (restrictionSelect ??= db.prepare(`
        SELECT groupJid, reason, restricted_by, until_time, created_at
        FROM group_restrictions
        WHERE groupJid = ?
    `)).get(groupJid) as any;
    if (!row) return null;
    if (Number(row.until_time) > 0 && Number(row.until_time) <= Date.now()) {
        (restrictionDelete ??= db.prepare('DELETE FROM group_restrictions WHERE groupJid = ?')).run(groupJid);
        return null;
    }
    return row;
}

export function setGroupRestriction(
    groupJid: string,
    reason: string,
    restrictedBy: string,
    untilTime = 0
): void {
    if (!groupJid.endsWith('@g.us')) throw new Error('El identificador no corresponde a un grupo.');
    db.prepare(`
        INSERT INTO group_restrictions (groupJid, reason, restricted_by, until_time, created_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(groupJid) DO UPDATE SET
            reason = excluded.reason,
            restricted_by = excluded.restricted_by,
            until_time = excluded.until_time,
            created_at = excluded.created_at
    `).run(groupJid, reason, restrictedBy, untilTime, Date.now());
}

export function removeGroupRestriction(groupJid: string): boolean {
    if (!groupJid.endsWith('@g.us')) return false;
    return db.prepare('DELETE FROM group_restrictions WHERE groupJid = ?').run(groupJid).changes > 0;
}

export function getTopActive(
    groupJid: string,
    limit: number = 30
) {
    const safeLimit = Math.max(
        1,
        Math.min(Number(limit) || 30, 100)
    );

    const stmt = db.prepare(`
        SELECT
            userJid AS jid,
            message_count
        FROM message_stats
        WHERE groupJid = ?
        ORDER BY message_count DESC
        LIMIT ?
    `);

    return stmt.all(groupJid, safeLimit) as any[];
}

export function getWarnings(
    groupJid: string,
    userJid: string
): number {
    const stmt = db.prepare(`
        SELECT count
        FROM warnings
        WHERE groupJid = ?
        AND userJid = ?
    `);

    const result = stmt.get(
        groupJid,
        userJid
    ) as any;

    return result ? result.count : 0;
}

export function addWarning(
    groupJid: string,
    userJid: string
): number {
    const current = getWarnings(
        groupJid,
        userJid
    );

    const next = current + 1;

    if (current === 0) {
        db.prepare(`
            INSERT INTO warnings (
                groupJid,
                userJid,
                count
            )
            VALUES (?, ?, ?)
        `).run(
            groupJid,
            userJid,
            next
        );
    } else {
        db.prepare(`
            UPDATE warnings
            SET count = ?,
                timestamp = CURRENT_TIMESTAMP
            WHERE groupJid = ?
            AND userJid = ?
        `).run(
            next,
            groupJid,
            userJid
        );
    }

    return next;
}

export function removeWarning(
    groupJid: string,
    userJid: string
): number {
    const current = getWarnings(
        groupJid,
        userJid
    );

    if (current <= 0) return 0;

    const next = current - 1;

    if (next === 0) {
        db.prepare(`
            DELETE FROM warnings
            WHERE groupJid = ?
            AND userJid = ?
        `).run(
            groupJid,
            userJid
        );
    } else {
        db.prepare(`
            UPDATE warnings
            SET count = ?,
                timestamp = CURRENT_TIMESTAMP
            WHERE groupJid = ?
            AND userJid = ?
        `).run(
            next,
            groupJid,
            userJid
        );
    }

    return next;
}

export function resetWarnings(
    groupJid: string,
    userJid: string
): number {
    db.prepare(`
        DELETE FROM warnings
        WHERE groupJid = ?
        AND userJid = ?
    `).run(
        groupJid,
        userJid
    );

    return 0;
}

export function getCooldown(userJid: string, action: string): number {
    if (isPremiumUser(userJid)) return 0;
    const row = db
        .prepare('SELECT until_time FROM economy_cooldowns WHERE userJid = ? AND action = ?')
        .get(userJid, action) as any;
    return row ? Number(row.until_time) : 0;
}

export function getPremiumUntil(userJid: string): number {
    const user = getUser(userJid);
    return Number(user?.premium_until || 0);
}

export function isPremiumUser(userJid: string): boolean {
    return getPremiumUntil(userJid) > Date.now();
}

export function addPremium(userJid: string, durationMs: number): number {
    const user = getUser(userJid);
    const now = Date.now();
    const until = Math.max(Number(user.premium_until || 0), now) + durationMs;
    updateUser(userJid, { premium_until: until });
    return until;
}

export function setCooldown(userJid: string, action: string, untilTime: number): void {
    db.prepare(`
        INSERT INTO economy_cooldowns (userJid, action, until_time)
        VALUES (?, ?, ?)
        ON CONFLICT(userJid, action) DO UPDATE SET until_time = excluded.until_time
    `).run(userJid, action, untilTime);
}

export function getSubBotConfig(phone: string) {
    const stmt = db.prepare('SELECT * FROM subbot_config WHERE phone = ?');
    return stmt.get(phone) as any;
}

export function setSubBotConfig(
    phone: string,
    data: Partial<{
        name: string;
        banner: string;
        owner_jid: string;
    }>
) {
    const existing = getSubBotConfig(phone);

    if (!existing) {
        if (!data.owner_jid) {
            throw new Error('owner_jid es requerido al crear nueva configuración');
        }
        db.prepare(`
            INSERT INTO subbot_config (phone, name, banner, owner_jid)
            VALUES (?, ?, ?, ?)
        `).run(phone, data.name || null, data.banner || null, data.owner_jid);
    } else {
        db.prepare(`
            UPDATE subbot_config
            SET name = COALESCE(?, name),
                banner = COALESCE(?, banner),
                updated_at = CURRENT_TIMESTAMP
            WHERE phone = ?
        `).run(
            data.name || null,
            data.banner || null,
            phone
        );
    }

    return getSubBotConfig(phone);
}

export function updateSubBotName(phone: string, name: string) {
    const existing = getSubBotConfig(phone);
    if (!existing) {
        throw new Error('Configuración de subbot no encontrada');
    }
    db.prepare(`
        UPDATE subbot_config
        SET name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE phone = ?
    `).run(name, phone);
    return getSubBotConfig(phone);
}

export function updateSubBotBanner(phone: string, banner: string) {
    const existing = getSubBotConfig(phone);
    if (!existing) {
        throw new Error('Configuración de subbot no encontrada');
    }
    db.prepare(`
        UPDATE subbot_config
        SET banner = ?, updated_at = CURRENT_TIMESTAMP
        WHERE phone = ?
    `).run(banner, phone);
    return getSubBotConfig(phone);
}

export { db };
