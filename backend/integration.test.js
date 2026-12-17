import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let server;
let baseUrl;
let testDirectory;

async function waitForServer() {
    for (let attempt = 0; attempt < 30; attempt += 1) {
        try {
            const response = await fetch(`${baseUrl}/api/categories`);
            if (response.ok) return;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Test server did not start.');
}

before(async () => {
    testDirectory = await mkdtemp(path.join(os.tmpdir(), 'focusflow-api-'));
    const port = 43000 + Math.floor(Math.random() * 1000);
    baseUrl = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ['server.js'], {
        cwd: path.dirname(fileURLToPath(import.meta.url)),
        env: { ...process.env, PORT: String(port), DB_PATH: path.join(testDirectory, 'tracker.db') },
        stdio: 'ignore'
    });
    await waitForServer();
});

after(async () => {
    if (server && server.exitCode === null) {
        const exited = new Promise(resolve => server.once('exit', resolve));
        server.kill();
        await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))]);
    }
    await rm(testDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('an acknowledged missed day remains saved after a fresh read', async () => {
    const date = '2026-08-30';
    const create = await fetch(`${baseUrl}/api/skipped-days`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, reason: 'Day off' })
    });
    assert.equal(create.status, 201);

    const savedDays = await (await fetch(`${baseUrl}/api/skipped-days`)).json();
    assert.ok(savedDays.some(day => day.date === date));
});

test('timer state preserves milliseconds and associated task data', async () => {
    const categories = await (await fetch(`${baseUrl}/api/categories`)).json();
    const category = categories[0];
    const taskResponse = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Restore me', category_id: category.id, weight: 1 })
    });
    const task = await taskResponse.json();

    const save = await fetch(`${baseUrl}/api/timer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            category_id: category.id,
            task_id: task.id,
            start_time: new Date().toISOString(),
            accumulated_ms: 123456,
            is_running: true
        })
    });
    assert.equal(save.status, 200);

    const timer = await (await fetch(`${baseUrl}/api/timer`)).json();
    assert.equal(timer.accumulated_ms, 123456);
    assert.equal(timer.task_id, task.id);
    assert.equal(timer.task_title, 'Restore me');
});

test('invalid dates and zero-length logs are rejected', async () => {
    const response = await fetch(`${baseUrl}/api/logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category_id: 1, duration_minutes: 0, date: '2026-99-99' })
    });
    assert.equal(response.status, 400);
});

test('immediate action stopwatch preserves label, mode, and cumulative time spent', async () => {
    const categories = await (await fetch(`${baseUrl}/api/categories`)).json();
    const otherCat = categories.find(c => c.name === 'Other Productive') || categories[0];

    const immediateId = 'imm-test-1';
    const saveImm = await fetch(`${baseUrl}/api/countdowns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            id: immediateId,
            title: 'Immediate Stopwatch Task',
            total_seconds: 0,
            remaining_seconds: 0,
            is_completed: 0,
            position: 0,
            mode: 'stopwatch',
            category_id: otherCat.id,
            weight: 0.7
        })
    });
    assert.equal(saveImm.status, 201);

    const startSw = await fetch(`${baseUrl}/api/timer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            category_id: otherCat.id,
            task_id: null,
            immediate_id: immediateId,
            start_time: new Date().toISOString(),
            accumulated_ms: 5000,
            is_running: true
        })
    });
    assert.equal(startSw.status, 200);

    const timerState = await (await fetch(`${baseUrl}/api/timer`)).json();
    assert.equal(timerState.immediate_id, immediateId);
    assert.equal(timerState.task_title, 'Immediate Stopwatch Task');
    assert.equal(timerState.task_weight, 0.7);

    const logRes = await fetch(`${baseUrl}/api/logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            category_id: otherCat.id,
            immediate_id: immediateId,
            duration_minutes: 25,
            date: '2026-12-13',
            notes: 'Immediate Stopwatch Task',
            weight: 0.7
        })
    });
    assert.equal(logRes.status, 201);

    const countdowns = await (await fetch(`${baseUrl}/api/countdowns`)).json();
    const item = countdowns.find(c => c.id === immediateId);
    assert.ok(item);
    assert.equal(item.mode, 'stopwatch');
    assert.equal(item.total_minutes_spent, 25);
});
