import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DB_PATH lets automated checks use an isolated database without touching a
// person's tracker. The normal application continues to use tracker_v2.db.
const dbPath = process.env.DB_PATH || path.resolve(__dirname, 'tracker_v2.db');

let db = null;
let dbPromise = null;

// Initialize the database and create tables
export async function getDatabaseConnection() {
    if (db) return db;
    if (dbPromise) return dbPromise;

    dbPromise = (async () => {
    const connection = await open({
        filename: dbPath,
        driver: sqlite3.Database
    });

    await connection.run('PRAGMA foreign_keys = ON');
    await connection.run('PRAGMA journal_mode = WAL');
    await connection.run('PRAGMA synchronous = NORMAL');
    connection.configure('busyTimeout', 5000);

    // Create categories table
    await connection.exec(`
        CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            is_productive BOOLEAN NOT NULL CHECK (is_productive IN (0, 1)),
            is_active BOOLEAN NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
            color_code TEXT NOT NULL,
            default_weight REAL NOT NULL DEFAULT 1.0
        )
    `);

    // Create time_logs table
    await connection.exec(`
        CREATE TABLE IF NOT EXISTS time_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category_id INTEGER NOT NULL,
            task_id INTEGER,
            immediate_id TEXT,
            duration_minutes INTEGER NOT NULL,
            date TEXT NOT NULL,
            notes TEXT,
            weight REAL DEFAULT 1.0,
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE,
            FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
        )
    `);

    // Create timer_state table
    await connection.exec(`
        CREATE TABLE IF NOT EXISTS timer_state (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category_id INTEGER,
            task_id INTEGER,
            start_time TEXT,
            accumulated_minutes INTEGER DEFAULT 0,
            accumulated_ms INTEGER DEFAULT 0,
            is_running BOOLEAN NOT NULL DEFAULT 0 CHECK (is_running IN (0, 1)),
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
            FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
        )
    `);

    // Create skipped_days table (for acknowledged but unlogged days)
    await connection.exec(`
        CREATE TABLE IF NOT EXISTS skipped_days (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL UNIQUE,
            reason TEXT
        )
    `);

    // Create tasks table
    await connection.exec(`
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            category_id INTEGER NOT NULL,
            weight REAL DEFAULT 1.0,
            is_completed BOOLEAN NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
            position INTEGER DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
        )
    `);

    // Create countdown_timers table (Immediate Action items: Countdown & Stopwatch)
    await connection.exec(`
        CREATE TABLE IF NOT EXISTS countdown_timers (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            total_seconds INTEGER NOT NULL,
            remaining_seconds INTEGER NOT NULL,
            is_completed BOOLEAN NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
            position INTEGER DEFAULT 0,
            mode TEXT NOT NULL DEFAULT 'countdown',
            category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
            weight REAL NOT NULL DEFAULT 1.0
        )
    `);

    // --- SCHEMA MIGRATIONS FOR EXISTING DATABASES ---
    try {
        await connection.exec("ALTER TABLE countdown_timers ADD COLUMN mode TEXT NOT NULL DEFAULT 'countdown'");
    } catch (e) {}

    try {
        await connection.exec('ALTER TABLE countdown_timers ADD COLUMN category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL');
    } catch (e) {}

    try {
        await connection.exec('ALTER TABLE countdown_timers ADD COLUMN weight REAL NOT NULL DEFAULT 1.0');
    } catch (e) {}

    try {
        await connection.exec('ALTER TABLE timer_state ADD COLUMN immediate_id TEXT');
    } catch (e) {}

    try {
        await connection.exec('ALTER TABLE time_logs ADD COLUMN immediate_id TEXT');
    } catch (e) {}

    // Auto-heal any stopwatch items that got saved with total_seconds = 0 as 'countdown'
    try {
        await connection.exec("UPDATE countdown_timers SET mode = 'stopwatch' WHERE total_seconds = 0");
    } catch (e) {}

    // Link existing unlinked logs whose notes & category match an Immediate Action item
    try {
        await connection.exec(`
            UPDATE time_logs
            SET immediate_id = (
                SELECT countdown_timers.id
                FROM countdown_timers
                WHERE countdown_timers.title = time_logs.notes
                  AND (countdown_timers.category_id IS NULL OR countdown_timers.category_id = time_logs.category_id)
                LIMIT 1
            )
            WHERE immediate_id IS NULL
              AND task_id IS NULL
              AND notes IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM countdown_timers
                WHERE countdown_timers.title = time_logs.notes
                  AND (countdown_timers.category_id IS NULL OR countdown_timers.category_id = time_logs.category_id)
              )
        `);
    } catch (e) {}
    // Keep every migration here so a request can never race a separate,
    // best-effort migration started by the HTTP server.
    try {
        await connection.exec('ALTER TABLE categories ADD COLUMN default_weight REAL NOT NULL DEFAULT 1.0');
    } catch (e) {}

    try {
        await connection.exec('ALTER TABLE tasks ADD COLUMN position INTEGER DEFAULT 0');
    } catch (e) {}

    try {
        await connection.exec('ALTER TABLE timer_state ADD COLUMN task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL');
    } catch (e) {}

    try {
        await connection.exec('ALTER TABLE timer_state ADD COLUMN accumulated_ms INTEGER DEFAULT 0');
    } catch (e) {}

    // Existing installations stored paused time only as rounded minutes.
    // Preserve it as the initial millisecond value for the more precise timer.
    await connection.exec(`
        UPDATE timer_state
        SET accumulated_ms = COALESCE(accumulated_minutes, 0) * 60000
        WHERE COALESCE(accumulated_ms, 0) = 0 AND COALESCE(accumulated_minutes, 0) > 0
    `);

    // NEW: Assign distinct position numbers to any existing tasks in SQLite
    try {
        await connection.exec('UPDATE tasks SET position = id WHERE position IS NULL OR position = 0');
    } catch (e) {}

    await connection.exec(`
        CREATE INDEX IF NOT EXISTS idx_time_logs_date ON time_logs(date);
        CREATE INDEX IF NOT EXISTS idx_time_logs_task_id ON time_logs(task_id);
        CREATE INDEX IF NOT EXISTS idx_time_logs_immediate_id ON time_logs(immediate_id);
    `);

    // AI Coach was removed. Delete its local history as part of the migration.
    await connection.exec('DROP TABLE IF EXISTS ai_chat_messages');

    // Seed default categories if empty
    const categoriesCount = await connection.get('SELECT COUNT(*) as count FROM categories');
    if (categoriesCount.count === 0) {
        const defaultCategories = [
            { name: 'Study', is_productive: 1, color_code: '#3b82f6', default_weight: 1.0 },
            { name: 'Coding', is_productive: 1, color_code: '#10b981', default_weight: 1.0 },
            { name: 'Other Productive', is_productive: 1, color_code: '#8b5cf6', default_weight: 0.8 },
            { name: 'Rest', is_productive: 0, color_code: '#ef4444', default_weight: 0.0 }
        ];

        const insertStmt = await connection.prepare(
            'INSERT INTO categories (name, is_productive, color_code, default_weight) VALUES (?, ?, ?, ?)'
        );
        for (const cat of defaultCategories) {
            await insertStmt.run(cat.name, cat.is_productive, cat.color_code, cat.default_weight);
        }
        await insertStmt.finalize();
        console.log('Default categories initialized.');
    }

    db = connection;
    return connection;
    })();

    try {
        return await dbPromise;
    } catch (error) {
        dbPromise = null;
        throw error;
    }
}

// Add cleanup function
export async function closeDatabaseConnection() {
    if (db) {
        await db.close();
        db = null;
        dbPromise = null;
    }
}
