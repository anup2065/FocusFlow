import express from 'express';
import cors from 'cors';
import { closeDatabaseConnection, getDatabaseConnection } from './database.js';

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(cors());
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function formatLocalDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function isValidDate(value) {
    if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year
        && parsed.getUTCMonth() === month - 1
        && parsed.getUTCDate() === day;
}

function addDaysToYMD(dateStr, deltaDays) {
    const [year, month, day] = dateStr.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day + deltaDays));
    return parsed.toISOString().split('T')[0];
}

function positiveInteger(value) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function weightBetweenZeroAndOne(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : null;
}

// Helper function to handle database operations safely
async function executeQuery(callback) {
    try {
        const db = await getDatabaseConnection();
        return await callback(db);
    } catch (error) {   
        console.error("Database query error:", error);
        throw error;
    }
}

// ==========================================
// 1. CATEGORIES API
// ==========================================

// Get all categories (with automatic default seeding fallback)
app.get('/api/categories', async (req, res) => {
    try {
        let categories = await executeQuery(db =>
            db.all('SELECT * FROM categories ORDER BY is_active DESC, name ASC')
        );

        // Auto-seed default categories if empty
        if (categories.length === 0) {
            await executeQuery(async db => {
                const defaultCategories = [
                    { name: 'Study', is_productive: 1, color_code: '#3b82f6', default_weight: 1.0 },
                    { name: 'Coding', is_productive: 1, color_code: '#10b981', default_weight: 1.0 },
                    { name: 'Other Productive', is_productive: 1, color_code: '#8b5cf6', default_weight: 0.8 },
                    { name: 'Rest', is_productive: 0, color_code: '#ef4444', default_weight: 0.0 }
                ];
                for (const cat of defaultCategories) {
                    await db.run(
                        'INSERT INTO categories (name, is_productive, color_code, default_weight) VALUES (?, ?, ?, ?)',
                        [cat.name, cat.is_productive, cat.color_code, cat.default_weight !== undefined ? cat.default_weight : 1.0]
                    );
                }
            });
            categories = await executeQuery(db =>
                db.all('SELECT * FROM categories ORDER BY is_active DESC, name ASC')
            );
        }

        res.json(categories);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch categories" });
    }
});

// Add a new custom category
app.post('/api/categories', async (req, res) => {
    const { name, is_productive, color_code, default_weight } = req.body;
    const categoryName = typeof name === 'string' ? name.trim() : '';
    if (!categoryName || categoryName.length > 100 || typeof is_productive !== 'boolean' || !COLOR_PATTERN.test(color_code || '')) {
        return res.status(400).json({ error: "Missing required category fields." });
    }

    const weight = default_weight !== undefined ? weightBetweenZeroAndOne(default_weight) : (is_productive ? 1.0 : 0.0);
    if (weight === null) return res.status(400).json({ error: 'Weight must be between 0 and 1.' });

    try {
        const result = await executeQuery(db =>
            db.run(
                'INSERT INTO categories (name, is_productive, color_code, default_weight) VALUES (?, ?, ?, ?)',
                [categoryName, is_productive ? 1 : 0, color_code, weight]
            )
        );
        res.status(201).json({ id: result.lastID, name: categoryName, is_productive, color_code, default_weight: weight, is_active: 1 });
    } catch (error) {
        if (error.message && error.message.includes('UNIQUE constraint failed')) {
            return res.status(400).json({ error: "A category with this name already exists." });
        }
        res.status(500).json({ error: "Failed to create category" });
    }
});

// Update category default weight
app.put('/api/categories/:id/weight', async (req, res) => {
    const { id } = req.params;
    const { default_weight } = req.body;
    if (default_weight === undefined) {
        return res.status(400).json({ error: "Weight is required." });
    }

    try {
        const weight = weightBetweenZeroAndOne(default_weight);
        if (weight === null) return res.status(400).json({ error: 'Weight must be between 0 and 1.' });
        const result = await executeQuery(db =>
            db.run('UPDATE categories SET default_weight = ? WHERE id = ?', [weight, id])
        );
        if (result.changes === 0) return res.status(404).json({ error: 'Category not found.' });
        res.json({ success: true, id, default_weight: weight });
    } catch (error) {
        console.error("Failed to update category weight:", error);
        res.status(500).json({ error: "Failed to update category weight" });
    }
});

// Toggle category active state (Soft Delete)
app.put('/api/categories/:id/toggle', async (req, res) => {
    const { id } = req.params;
    const { is_active } = req.body;

    try {
        await executeQuery(db =>
            db.run('UPDATE categories SET is_active = ? WHERE id = ?', [is_active ? 1 : 0, id])
        );
        res.json({ success: true, id, is_active });
    } catch (error) {
        res.status(500).json({ error: "Failed to update category state" });
    }
});


// ==========================================
// 2. TIME LOGS API
// ==========================================

// Get all logs for a date range
app.get('/api/logs', async (req, res) => {
    const { startDate, endDate } = req.query; // YYYY-MM-DD
    if ((startDate && !isValidDate(startDate)) || (endDate && !isValidDate(endDate))
        || (startDate && endDate && startDate > endDate)) {
        return res.status(400).json({ error: 'Use a valid chronological date range.' });
    }

    try {
        let query = `
            SELECT time_logs.*, categories.name as category_name, categories.color_code, categories.is_productive 
            FROM time_logs 
            JOIN categories ON time_logs.category_id = categories.id
        `;
        let params = [];

        if (startDate && endDate) {
            query += ' WHERE date BETWEEN ? AND ?';
            params = [startDate, endDate];
        } else if (startDate) {
            query += ' WHERE date = ?';
            params = [startDate];
        }
        query += ' ORDER BY date DESC, time_logs.id DESC LIMIT 10000';

        const logs = await executeQuery(db => db.all(query, params));
        res.json(logs);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch time logs" });
    }
});

// Add a new time log (Supports task_id and immediate_id)
app.post('/api/logs', async (req, res) => {
    const { category_id, task_id, immediate_id, duration_minutes, date, notes, weight } = req.body;
    const categoryId = positiveInteger(category_id);
    const taskId = task_id === null || task_id === undefined || task_id === '' ? null : positiveInteger(task_id);
    const immediateId = typeof immediate_id === 'string' && immediate_id.trim() ? immediate_id.trim() : null;
    const duration = positiveInteger(duration_minutes);
    const logWeight = weight === undefined ? 1.0 : weightBetweenZeroAndOne(weight);
    const safeNotes = typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';
    if (!categoryId || !duration || !isValidDate(date) || logWeight === null
        || (task_id !== null && task_id !== undefined && task_id !== '' && !taskId)) {
        return res.status(400).json({ error: "Missing required log fields." });
    }

    try {
        const result = await executeQuery(db =>
            db.run(
                'INSERT INTO time_logs (category_id, task_id, immediate_id, duration_minutes, date, notes, weight) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [categoryId, taskId, immediateId, duration, date, safeNotes, logWeight]
            )
        );
        res.status(201).json({ id: result.lastID, category_id: categoryId, task_id: taskId, immediate_id: immediateId, duration_minutes: duration, date, notes: safeNotes, weight: logWeight });
    } catch (error) {
        res.status(500).json({ error: "Failed to save time log" });
    }
});

// Delete an incorrect log
app.delete('/api/logs/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await executeQuery(db => db.run('DELETE FROM time_logs WHERE id = ?', [id]));
        res.json({ success: true, message: "Log deleted successfully." });
    } catch (error) {
        res.status(500).json({ error: "Failed to delete log" });
    }
});


// ==========================================
// 3. TIMER STATE API
// ==========================================

// ==========================================
// 2B. SKIPPED DAYS API
// ==========================================
app.get('/api/skipped-days', async (req, res) => {
    try {
        const skippedDays = await executeQuery(db =>
            db.all('SELECT * FROM skipped_days ORDER BY date DESC')
        );
        res.json(skippedDays);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch skipped days' });
    }
});

// The dashboard only needs this one value to decide when missing-day reminders
// should begin; returning every historical row was needlessly memory-intensive.
app.get('/api/logs/oldest', async (req, res) => {
    try {
        const oldestLog = await executeQuery(db =>
            db.get('SELECT date FROM time_logs ORDER BY date ASC LIMIT 1')
        );
        res.json(oldestLog || null);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch oldest time log' });
    }
});

app.post('/api/skipped-days', async (req, res) => {
    const { date, reason = '' } = req.body;
    if (!isValidDate(date)) {
        return res.status(400).json({ error: 'A valid date is required.' });
    }

    try {
        const savedReason = String(reason).slice(0, 500);
        await executeQuery(db =>
            db.run('INSERT INTO skipped_days (date, reason) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET reason = excluded.reason', [date, savedReason])
        );
        res.status(201).json({ date, reason: savedReason });
    } catch (error) {
        res.status(500).json({ error: 'Failed to save skipped day' });
    }
});

app.delete('/api/skipped-days/:date', async (req, res) => {
    const { date } = req.params;
    if (!isValidDate(date)) {
        return res.status(400).json({ error: 'A valid date is required.' });
    }

    try {
        await executeQuery(db => db.run('DELETE FROM skipped_days WHERE date = ?', [date]));
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete skipped day' });
    }
});

// Get current active timer state
app.get('/api/timer', async (req, res) => {
    try {
        const timer = await executeQuery(db => db.get(`
            SELECT timer_state.*,
                   COALESCE(tasks.title, countdown_timers.title) AS task_title,
                   COALESCE(tasks.weight, countdown_timers.weight) AS task_weight
            FROM timer_state
            LEFT JOIN tasks ON tasks.id = timer_state.task_id
            LEFT JOIN countdown_timers ON countdown_timers.id = timer_state.immediate_id
            LIMIT 1
        `));
        res.json(timer || {
            is_running: 0,
            category_id: null,
            task_id: null,
            immediate_id: null,
            start_time: null,
            accumulated_minutes: 0,
            accumulated_ms: 0
        });
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch timer state" });
    }
});

// Save or Update active timer state
app.post('/api/timer', async (req, res) => {
    const { category_id, task_id, immediate_id, start_time, accumulated_ms, is_running } = req.body;
    const categoryId = category_id === null || category_id === undefined ? null : positiveInteger(category_id);
    const taskId = task_id === null || task_id === undefined ? null : positiveInteger(task_id);
    const immediateId = typeof immediate_id === 'string' && immediate_id.trim() ? immediate_id.trim() : null;
    const elapsedMs = Number(accumulated_ms);
    const running = Boolean(is_running);
    const startTime = start_time === null || start_time === undefined ? null : new Date(start_time);

    if ((category_id !== null && category_id !== undefined && !categoryId)
        || (task_id !== null && task_id !== undefined && !taskId)
        || !Number.isFinite(elapsedMs) || elapsedMs < 0 || !Number.isInteger(elapsedMs)
        || (running && (!categoryId || !startTime || Number.isNaN(startTime.getTime())))) {
        return res.status(400).json({ error: 'Invalid timer state.' });
    }

    try {
        await executeQuery(async db => {
            const existing = await db.get('SELECT id FROM timer_state LIMIT 1');
            if (existing) {
                await db.run(
                    'UPDATE timer_state SET category_id = ?, task_id = ?, immediate_id = ?, start_time = ?, accumulated_minutes = ?, accumulated_ms = ?, is_running = ? WHERE id = ?',
                    [categoryId, taskId, immediateId, startTime ? startTime.toISOString() : null, Math.round(elapsedMs / 60000), elapsedMs, running ? 1 : 0, existing.id]
                );
            } else {
                await db.run(
                    'INSERT INTO timer_state (category_id, task_id, immediate_id, start_time, accumulated_minutes, accumulated_ms, is_running) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [categoryId, taskId, immediateId, startTime ? startTime.toISOString() : null, Math.round(elapsedMs / 60000), elapsedMs, running ? 1 : 0]
                );
            }
        });
        res.json({ success: true, category_id: categoryId, task_id: taskId, immediate_id: immediateId, start_time: startTime ? startTime.toISOString() : null, accumulated_ms: elapsedMs, is_running: running ? 1 : 0 });
    } catch (error) {
        res.status(500).json({ error: "Failed to save timer state" });
    }
});


// ==========================================
// 4. ADVANCED ANALYTICS ENGINE
// ==========================================
app.get('/api/analytics', async (req, res) => {
    const { startDate, endDate } = req.query; // YYYY-MM-DD
    if (!isValidDate(startDate) || !isValidDate(endDate) || startDate > endDate) {
        return res.status(400).json({ error: "Use a valid chronological date range." });
    }

    try {
        await executeQuery(async db => {
            const logs = await db.all(`
                SELECT time_logs.*, categories.is_productive 
                FROM time_logs 
                JOIN categories ON time_logs.category_id = categories.id
                WHERE date BETWEEN ? AND ?
            `, [startDate, endDate]);

            let productiveMinutes = 0;
            let totalMinutes = 0;
            let focusBlocks = 0;

            logs.forEach(log => {
                totalMinutes += log.duration_minutes;
                if (log.is_productive) {
                    const weightedContribution = log.duration_minutes * log.weight;
                    productiveMinutes += weightedContribution;

                    if (log.duration_minutes >= 25) {
                        focusBlocks += Math.floor(log.duration_minutes / 25);
                    }
                }
            });

            const productivityRatio = totalMinutes > 0 ? Math.round((productiveMinutes / totalMinutes) * 100) : 0;

            const dailyBreakdown = {};
            let cursorDate = startDate;
            while (cursorDate <= endDate) {
                dailyBreakdown[cursorDate] = { productive: 0, total: 0 };
                cursorDate = addDaysToYMD(cursorDate, 1);
            }

            logs.forEach(log => {
                if (!dailyBreakdown[log.date]) {
                    dailyBreakdown[log.date] = { productive: 0, total: 0 };
                }
                dailyBreakdown[log.date].total += log.duration_minutes;
                if (log.is_productive) {
                    const w = log.weight !== undefined && log.weight !== null ? Number(log.weight) : 1.0;
                    dailyBreakdown[log.date].productive += (log.duration_minutes * w);
                }
            });

            const dailyValues = Object.values(dailyBreakdown).map(d => d.productive);
            const totalDays = dailyValues.length || 1;
            const avgDailyMinutes = productiveMinutes / totalDays;

            let varianceSum = 0;
            dailyValues.forEach(val => {
                varianceSum += Math.pow(val - avgDailyMinutes, 2);
            });
            const stdDev = Math.sqrt(varianceSum / totalDays);

            let consistencyScore = null;
            if (totalDays > 1) {
                if (avgDailyMinutes > 0) {
                    const relativeVariance = stdDev / avgDailyMinutes;
                    consistencyScore = Math.max(0, Math.round(100 - (relativeVariance * 40)));
                } else {
                    consistencyScore = 0;
                }
            }

            const baselineStartStr = addDaysToYMD(startDate, -28);
            const baselineEndStr = addDaysToYMD(startDate, -1);

            const baselineLogs = await db.all(`
                SELECT time_logs.duration_minutes, time_logs.weight
                FROM time_logs 
                JOIN categories ON time_logs.category_id = categories.id
                WHERE categories.is_productive = 1 
                  AND date BETWEEN ? AND ?
            `, [baselineStartStr, baselineEndStr]);

            let totalBaselineMinutes = 0;
            baselineLogs.forEach(log => {
                const w = log.weight !== undefined && log.weight !== null ? Number(log.weight) : 1.0;
                totalBaselineMinutes += (log.duration_minutes * w);
            });

            const weeklyBaselineAvg = totalBaselineMinutes / 4;
            const currentPeriodDays = totalDays;
            const currentPeriodWeeklyScaled = (productiveMinutes / currentPeriodDays) * 7;

            let momentumScore = 0;
            if (weeklyBaselineAvg > 0) {
                momentumScore = Math.round(((currentPeriodWeeklyScaled / weeklyBaselineAvg) - 1) * 100);
            } else if (productiveMinutes > 0) {
                momentumScore = 100;
            }

            const heatmapBreakdown = {};
            const todayStr = formatLocalDate(new Date());
            const startYearDateStr = addDaysToYMD(todayStr, -364);

            let heatCursor = startYearDateStr;
            while (heatCursor <= todayStr) {
                heatmapBreakdown[heatCursor] = { productive: 0, total: 0 };
                heatCursor = addDaysToYMD(heatCursor, 1);
            }

            const yearLogs = await db.all(`
                SELECT time_logs.*, categories.is_productive 
                FROM time_logs 
                JOIN categories ON time_logs.category_id = categories.id
                WHERE date >= ?
                ORDER BY date DESC
                LIMIT 10000
            `, [startYearDateStr]);

            yearLogs.forEach(log => {
                if (heatmapBreakdown[log.date]) {
                    heatmapBreakdown[log.date].total += log.duration_minutes;
                    if (log.is_productive) {
                        const w = log.weight !== undefined && log.weight !== null ? Number(log.weight) : 1.0;
                        heatmapBreakdown[log.date].productive += (log.duration_minutes * w);
                    }
                }
            });

            Object.values(heatmapBreakdown).forEach(day => {
                day.productive = Math.round(day.productive * 10) / 10;
            });

            res.json({
                totalMinutes,
                productiveMinutes,
                productivityRatio,
                focusBlocks,
                consistencyScore,
                momentumScore,
                dailyBreakdown,
                heatmapBreakdown
            });
        });
    } catch (error) {
        res.status(500).json({ error: "Failed to generate analytics data" });
    }
});


// ==========================================
// 6. TASKS / TO-DO API
// ==========================================

// Get all tasks (Sorted safely by completion status, position, and ID)
app.get('/api/tasks', async (req, res) => {
    try {
        const tasks = await executeQuery(db =>
            db.all(`
                SELECT tasks.*, 
                       categories.name as category_name, 
                       categories.color_code, 
                       categories.is_productive,
                       categories.default_weight as category_default_weight,
                       COALESCE(SUM(time_logs.duration_minutes), 0) as total_minutes_spent
                FROM tasks 
                JOIN categories ON tasks.category_id = categories.id
                LEFT JOIN time_logs ON time_logs.task_id = tasks.id
                GROUP BY tasks.id
                ORDER BY tasks.is_completed ASC, 
                         CASE WHEN tasks.position IS NOT NULL AND tasks.position > 0 THEN tasks.position ELSE tasks.id END ASC, 
                         tasks.id ASC
            `)
        );
        res.json(tasks);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch tasks" });
    }
});

// Create a new task (Inserts at position 1 so new tasks appear at the top)
app.post('/api/tasks', async (req, res) => {
    const { title, category_id, weight } = req.body;
    const taskTitle = typeof title === 'string' ? title.trim() : '';
    const categoryId = positiveInteger(category_id);
    const taskWeight = weight === undefined ? 1.0 : weightBetweenZeroAndOne(weight);
    if (!taskTitle || taskTitle.length > 200 || !categoryId || taskWeight === null) {
        return res.status(400).json({ error: "Title and category are required." });
    }

    try {
        const createdAt = formatLocalDate();
        let lastID;

        await executeQuery(async db => {
            // Shift all existing tasks down by 1 so position 1 is free
            await db.run('UPDATE tasks SET position = COALESCE(position, 0) + 1');
            const result = await db.run(
                'INSERT INTO tasks (title, category_id, weight, position, created_at) VALUES (?, ?, ?, 1, ?)',
                [taskTitle, categoryId, taskWeight, createdAt]
            );
            lastID = result.lastID;
        });

        res.status(201).json({ id: lastID, title: taskTitle, category_id: categoryId, weight: taskWeight, is_completed: 0, position: 1, created_at: createdAt });
    } catch (error) {
        res.status(500).json({ error: "Failed to create task" });
    }
});

// Save bulk reordered task positions (Drag & Drop)
app.put('/api/tasks/reorder', async (req, res) => {
    let taskOrders = req.body.taskOrders || req.body;
    if (typeof taskOrders === 'string') {
        try { taskOrders = JSON.parse(taskOrders); } catch (e) {}
    }

    if (!Array.isArray(taskOrders)) {
        return res.status(400).json({ error: "Invalid task orders payload." });
    }

    try {
        await executeQuery(async db => {
            await db.run('BEGIN IMMEDIATE');
            try {
                for (const item of taskOrders) {
                    const taskId = positiveInteger(item?.id);
                    const position = positiveInteger(item?.position);
                    if (!taskId || !position) throw new Error('Invalid task order item.');
                    await db.run('UPDATE tasks SET position = ? WHERE id = ?', [position, taskId]);
                }
                await db.run('COMMIT');
            } catch (err) {
                await db.run('ROLLBACK').catch(() => {});
                throw err;
            }
        });
        res.json({ success: true });
    } catch (error) {
        console.error("Task reorder error:", error);
        res.status(500).json({ error: "Failed to reorder tasks" });
    }
});

// Update task title (Inline Edit)
app.put('/api/tasks/:id', async (req, res) => {
    const { id } = req.params;
    const { title } = req.body;
    if (!title || !title.trim()) {
        return res.status(400).json({ error: "Title is required." });
    }

    try {
        const result = await executeQuery(db =>
            db.run('UPDATE tasks SET title = ? WHERE id = ?', [title.trim(), id])
        );
        if (result.changes === 0) return res.status(404).json({ error: 'Task not found.' });
        res.json({ success: true, id, title: title.trim() });
    } catch (error) {
        res.status(500).json({ error: "Failed to update task title" });
    }
});

// Toggle task completion
app.put('/api/tasks/:id/toggle', async (req, res) => {
    const { id } = req.params;
    const { is_completed } = req.body;

    try {
        await executeQuery(db =>
            db.run('UPDATE tasks SET is_completed = ? WHERE id = ?', [is_completed ? 1 : 0, id])
        );
        res.json({ success: true, id, is_completed });
    } catch (error) {
        res.status(500).json({ error: "Failed to update task state" });
    }
});

// Clear all completed tasks (keeps time_logs intact via ON DELETE SET NULL)
app.delete('/api/tasks/completed', async (req, res) => {
    try {
        const result = await executeQuery(db =>
            db.run('DELETE FROM tasks WHERE is_completed = 1')
        );
        res.json({ success: true, deletedCount: result.changes || 0 });
    } catch (error) {
        res.status(500).json({ error: "Failed to clear completed tasks" });
    }
});

// Delete a task
app.delete('/api/tasks/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await executeQuery(db => db.run('DELETE FROM tasks WHERE id = ?', [id]));
        res.json({ success: true, message: "Task deleted successfully." });
    } catch (error) {
        res.status(500).json({ error: "Failed to delete task" });
    }
});

// ==========================================
// 7. COUNTDOWN TIMERS API (Offline SQLite)
// ==========================================
app.get('/api/countdowns', async (req, res) => {
    try {
        const timers = await executeQuery(db =>
            db.all(`
                SELECT countdown_timers.*,
                       categories.name AS category_name,
                       categories.color_code AS category_color,
                       categories.is_productive AS category_is_productive,
                       COALESCE(SUM(time_logs.duration_minutes), 0) AS total_minutes_spent
                FROM countdown_timers
                LEFT JOIN categories ON categories.id = countdown_timers.category_id
                LEFT JOIN time_logs ON time_logs.immediate_id = countdown_timers.id
                GROUP BY countdown_timers.id
                ORDER BY countdown_timers.is_completed ASC, countdown_timers.position ASC
            `)
        );
        res.json(timers);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch immediate actions" });
    }
});

app.post('/api/countdowns', async (req, res) => {
    const {
        id,
        title,
        total_seconds,
        remaining_seconds,
        is_completed = 0,
        position = 0,
        mode = 'countdown',
        category_id = null,
        weight = 1.0
    } = req.body;

    const safeMode = mode === 'stopwatch' ? 'stopwatch' : 'countdown';
    const categoryId = category_id === null || category_id === undefined || category_id === '' ? null : positiveInteger(category_id);
    const parsedWeight = weightBetweenZeroAndOne(weight);
    const itemWeight = parsedWeight !== null ? parsedWeight : 1.0;

    if (!id || !title || !Number.isFinite(Number(total_seconds))) {
        return res.status(400).json({ error: "Invalid immediate action data" });
    }
    try {
        await executeQuery(db =>
            db.run(
                `INSERT INTO countdown_timers (id, title, total_seconds, remaining_seconds, is_completed, position, mode, category_id, weight)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    total_seconds = excluded.total_seconds,
                    remaining_seconds = excluded.remaining_seconds,
                    is_completed = excluded.is_completed,
                    position = excluded.position,
                    mode = excluded.mode,
                    category_id = excluded.category_id,
                    weight = excluded.weight`,
                [
                    String(id),
                    String(title).trim(),
                    Number(total_seconds),
                    Number(remaining_seconds),
                    is_completed ? 1 : 0,
                    Number(position) || 0,
                    safeMode,
                    categoryId,
                    itemWeight
                ]
            )
        );
        res.status(201).json({ success: true, id });
    } catch (error) {
        console.error("Immediate action save error:", error);
        res.status(500).json({ error: "Failed to save immediate action" });
    }
});

// Clear all completed immediate actions (keeps time_logs intact)
app.delete('/api/countdowns/completed', async (req, res) => {
    try {
        const result = await executeQuery(db =>
            db.run('DELETE FROM countdown_timers WHERE is_completed = 1')
        );
        res.json({ success: true, deletedCount: result.changes || 0 });
    } catch (error) {
        res.status(500).json({ error: "Failed to clear completed immediate actions" });
    }
});

app.delete('/api/countdowns/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await executeQuery(db => db.run('DELETE FROM countdown_timers WHERE id = ?', [id]));
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: "Failed to delete countdown timer" });
    }
});

app.put('/api/countdowns/reorder', async (req, res) => {
    const { timerOrders } = req.body;
    if (!Array.isArray(timerOrders)) return res.status(400).json({ error: "Invalid payload" });
    try {
        await executeQuery(async db => {
            await db.run('BEGIN IMMEDIATE');
            try {
                for (const item of timerOrders) {
                    if (!item?.id || !Number.isInteger(Number(item.position))) {
                        throw new Error('Invalid immediate action order item.');
                    }
                    await db.run('UPDATE countdown_timers SET position = ? WHERE id = ?', [Number(item.position), String(item.id)]);
                }
                await db.run('COMMIT');
            } catch (err) {
                await db.run('ROLLBACK').catch(() => {});
                throw err;
            }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: "Failed to reorder immediate actions" });
    }
});

const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running locally on http://localhost:${PORT}`);
});

async function shutdown(signal) {
    console.log(`${signal} received; closing server.`);
    server.close(async () => {
        try {
            await closeDatabaseConnection();
            process.exit(0);
        } catch (error) {
            console.error('Shutdown error:', error);
            process.exit(1);
        }
    });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
