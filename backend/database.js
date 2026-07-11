import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Change from 'tracker.db' to 'tracker_v2.db'
const dbPath = path.resolve(__dirname, 'tracker_v2.db');

let db = null;

// Initialize the database and create tables
export async function getDatabaseConnection() {
    if (db) return db;

    db = await open({
        filename: dbPath,
        driver: sqlite3.Database
    });

    // Enable Foreign Key support in SQLite
    await db.run('PRAGMA foreign_keys = ON');

    // Create categories table
    await db.exec(`
        CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            is_productive BOOLEAN NOT NULL CHECK (is_productive IN (0, 1)),
            is_active BOOLEAN NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
            color_code TEXT NOT NULL
        )
    `);

    // Create time_logs table (Updated with weight column)
    await db.exec(`
        CREATE TABLE IF NOT EXISTS time_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category_id INTEGER NOT NULL,
            duration_minutes INTEGER NOT NULL,
            date TEXT NOT NULL,
            notes TEXT,
            weight REAL DEFAULT 1.0,
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
        )
    `);

    // Create timer_state table
    await db.exec(`
        CREATE TABLE IF NOT EXISTS timer_state (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category_id INTEGER,
            start_time TEXT,
            accumulated_minutes INTEGER DEFAULT 0,
            is_running BOOLEAN NOT NULL DEFAULT 0 CHECK (is_running IN (0, 1)),
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
        )
    `);

    // Seed default categories if the table is empty
    const categoriesCount = await db.get('SELECT COUNT(*) as count FROM categories');
    if (categoriesCount.count === 0) {
        const defaultCategories = [
            { name: 'Study', is_productive: 1, color_code: '#3b82f6' },            // Blue
            { name: 'Coding', is_productive: 1, color_code: '#10b981' },           // Green
            { name: 'Other Productive', is_productive: 1, color_code: '#8b5cf6' }, // Purple
            { name: 'Rest', is_productive: 0, color_code: '#ef4444' }              // Red
        ];

        const insertStmt = await db.prepare(
            'INSERT INTO categories (name, is_productive, color_code) VALUES (?, ?, ?)'
        );
        for (const cat of defaultCategories) {
            await insertStmt.run(cat.name, cat.is_productive, cat.color_code);
        }
        await insertStmt.finalize();
        console.log('Default categories initialized.');
    }

    return db;
}