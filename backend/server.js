import express from 'express';
import cors from 'cors';
import { getDatabaseConnection } from './database.js';

const app = express();
const PORT = 5000; // Running backend on 5000 (frontend will run on 3000/5173 later)

app.use(cors());
app.use(express.json());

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

// Get all categories (active & inactive)
app.get('/api/categories', async (req, res) => {
    try {
        const categories = await executeQuery(db =>
            db.all('SELECT * FROM categories ORDER BY is_active DESC, name ASC')
        );
        res.json(categories);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch categories" });
    }
});

// Add a new custom category
app.post('/api/categories', async (req, res) => {
    const { name, is_productive, color_code } = req.body;
    if (!name || is_productive === undefined || !color_code) {
        return res.status(400).json({ error: "Missing required category fields." });
    }

    try {
        const result = await executeQuery(db =>
            db.run(
                'INSERT INTO categories (name, is_productive, color_code) VALUES (?, ?, ?)',
                [name, is_productive ? 1 : 0, color_code]
            )
        );
        res.status(201).json({ id: result.lastID, name, is_productive, color_code, is_active: 1 });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint failed')) {
            return res.status(400).json({ error: "A category with this name already exists." });
        }
        res.status(500).json({ error: "Failed to create category" });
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
    const { startDate, endDate } = req.query; // Expecting YYYY-MM-DD formats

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
        query += ' ORDER BY date DESC, time_logs.id DESC';

        const logs = await executeQuery(db => db.all(query, params));
        res.json(logs);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch time logs" });
    }
});

// Add a new time log (Updated to support weight)
app.post('/api/logs', async (req, res) => {
    const { category_id, duration_minutes, date, notes, weight } = req.body;
    if (!category_id || !duration_minutes || !date) {
        return res.status(400).json({ error: "Missing required log fields." });
    }

    try {
        const result = await executeQuery(db =>
            db.run(
                'INSERT INTO time_logs (category_id, duration_minutes, date, notes, weight) VALUES (?, ?, ?, ?, ?)',
                [category_id, duration_minutes, date, notes || '', weight !== undefined ? parseFloat(weight) : 1.0]
            )
        );
        res.status(201).json({ id: result.lastID, category_id, duration_minutes, date, notes, weight });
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

// Get current active timer state
app.get('/api/timer', async (req, res) => {
    try {
        const timer = await executeQuery(db => db.get('SELECT * FROM timer_state LIMIT 1'));
        res.json(timer || { is_running: 0, category_id: null, start_time: null, accumulated_minutes: 0 });
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch timer state" });
    }
});

// Save or Update active timer state
app.post('/api/timer', async (req, res) => {
    const { category_id, start_time, accumulated_minutes, is_running } = req.body;

    try {
        await executeQuery(async db => {
            // Check if a timer state row already exists
            const existing = await db.get('SELECT id FROM timer_state LIMIT 1');
            if (existing) {
                await db.run(
                    'UPDATE timer_state SET category_id = ?, start_time = ?, accumulated_minutes = ?, is_running = ? WHERE id = ?',
                    [category_id, start_time, accumulated_minutes, is_running ? 1 : 0, existing.id]
                );
            } else {
                await db.run(
                    'INSERT INTO timer_state (category_id, start_time, accumulated_minutes, is_running) VALUES (?, ?, ?, ?)',
                    [category_id, start_time, accumulated_minutes, is_running ? 1 : 0]
                );
            }
        });
        res.json({ success: true, category_id, start_time, accumulated_minutes, is_running });
    } catch (error) {
        res.status(500).json({ error: "Failed to save timer state" });
    }
});


// ==========================================
// 4. ADVANCED ANALYTICS ENGINE
// ==========================================
// ==========================================
// 4. ADVANCED ANALYTICS ENGINE (UPDATED FOR RATIO HEATMAP)
// ==========================================
app.get('/api/analytics', async (req, res) => {
    const { startDate, endDate } = req.query; // YYYY-MM-DD
    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Must specify both startDate and endDate." });
    }

    try {
        await executeQuery(async db => {
            // 1. Get logs only in the selected period for range-specific metrics
            const logs = await db.all(`
                SELECT time_logs.*, categories.is_productive 
                FROM time_logs 
                JOIN categories ON time_logs.category_id = categories.id
                WHERE date BETWEEN ? AND ?
            `, [startDate, endDate]);

            // Productivity calculations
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

            // 2. Consistency Index calculations (Only if range is more than 1 day)
            const dailyBreakdown = {};
            let current = new Date(startDate);
            const last = new Date(endDate);
            while (current <= last) {
                const dateStr = current.toISOString().split('T')[0];
                dailyBreakdown[dateStr] = { productive: 0, total: 0 };
                current.setDate(current.getDate() + 1);
            }

            logs.forEach(log => {
                if (!dailyBreakdown[log.date]) {
                    dailyBreakdown[log.date] = { productive: 0, total: 0 };
                }
                dailyBreakdown[log.date].total += log.duration_minutes;
                if (log.is_productive) {
                    dailyBreakdown[log.date].productive += (log.duration_minutes * log.weight);
                }
            });

            const dailyValues = Object.values(dailyBreakdown).map(d => d.productive);
            const totalDays = dailyValues.length;
            const avgDailyMinutes = productiveMinutes / totalDays;

            let varianceSum = 0;
            dailyValues.forEach(val => {
                varianceSum += Math.pow(val - avgDailyMinutes, 2);
            });
            const stdDev = totalDays > 0 ? Math.sqrt(varianceSum / totalDays) : 0;

            let consistencyScore = null; // Default to null for single-day views

            if (totalDays > 1) { // Only calculate standard deviation if we have 2+ days
                if (avgDailyMinutes > 0) {
                    const relativeVariance = stdDev / avgDailyMinutes;
                    consistencyScore = Math.max(0, Math.round(100 - (relativeVariance * 40)));
                } else {
                    consistencyScore = 0;
                }
            }

            // 3. Momentum calculations
            const baselineStart = new Date(startDate);
            baselineStart.setDate(baselineStart.getDate() - 28);
            const baselineEnd = new Date(startDate);
            baselineEnd.setDate(baselineEnd.getDate() - 1);

            const baselineLogs = await db.all(`
                SELECT time_logs.duration_minutes 
                FROM time_logs 
                JOIN categories ON time_logs.category_id = categories.id
                WHERE categories.is_productive = 1 
                  AND date BETWEEN ? AND ?
            `, [baselineStart.toISOString().split('T')[0], baselineEnd.toISOString().split('T')[0]]);

            let totalBaselineMinutes = 0;
            baselineLogs.forEach(log => totalBaselineMinutes += log.duration_minutes);

            const weeklyBaselineAvg = totalBaselineMinutes / 4;
            const currentPeriodDays = (new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24) + 1;
            const currentPeriodWeeklyScaled = (productiveMinutes / currentPeriodDays) * 7;

            let momentumScore = 0;
            if (weeklyBaselineAvg > 0) {
                momentumScore = Math.round(((currentPeriodWeeklyScaled / weeklyBaselineAvg) - 1) * 100);
            } else if (productiveMinutes > 0) {
                momentumScore = 100;
            }

            // --- UNIVERSAL HEATMAP BREAKDOWN (Safe Local Time Version) ---
            const formatLocalDate = (dateObj) => {
                const year = dateObj.getFullYear();
                const month = String(dateObj.getMonth() + 1).padStart(2, '0');
                const day = String(dateObj.getDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
            };

            const heatmapBreakdown = {};
            const todayDate = new Date();
            const startYearDate = new Date();
            startYearDate.setDate(todayDate.getDate() - 364);

            let temp = new Date(startYearDate);
            // Set hours to noon to prevent Daylight Saving Time or midnight shifts
            temp.setHours(12, 0, 0, 0);
            todayDate.setHours(12, 0, 0, 0);

            while (temp <= todayDate) {
                const dateStr = formatLocalDate(temp);
                heatmapBreakdown[dateStr] = { productive: 0, total: 0 };
                temp.setDate(temp.getDate() + 1);
            }

            const startYearDateStr = formatLocalDate(startYearDate);
            const yearLogs = await db.all(`
                SELECT time_logs.*, categories.is_productive 
                FROM time_logs 
                JOIN categories ON time_logs.category_id = categories.id
                WHERE date >= ?
            `, [startYearDateStr]);

            yearLogs.forEach(log => {
                if (heatmapBreakdown[log.date]) {
                    heatmapBreakdown[log.date].total += log.duration_minutes;
                    if (log.is_productive) {
                        heatmapBreakdown[log.date].productive += (log.duration_minutes * log.weight);
                    }
                }
            });

            res.json({
                totalMinutes,
                productiveMinutes,
                productivityRatio,
                focusBlocks,
                consistencyScore,
                momentumScore,
                dailyBreakdown,
                heatmapBreakdown // Sent separately so the heatmap doesn't lose old days
            });
        });
    } catch (error) {
        res.status(500).json({ error: "Failed to generate analytics data" });
    }
});

app.listen(PORT, () => {
    console.log(`Server running locally on http://localhost:${PORT}`);
});