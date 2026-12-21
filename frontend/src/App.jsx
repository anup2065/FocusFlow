import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import {
  Play, Pause, RotateCcw, Plus, Trash2, Calendar,
  TrendingUp, Award, Clock, Flame, CheckCircle, AlertTriangle,
  CheckSquare, GripVertical, Edit2, Check, X,
  Timer, Bell, BellOff, Target, Copy
} from 'lucide-react';
import {
  PieChart, Pie, Cell, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend
} from 'recharts';

// Helper to extract exact YYYY-MM-DD in local time
const formatLocalDate = (dateObj) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Pure UTC YYYY-MM-DD arithmetic (immune to DST/timezone off-by-one shifts)
const addDaysToYMD = (dateStr, deltaDays) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return parsed.toISOString().split('T')[0];
};

// Format stopwatch seconds nicely -> HH:MM:SS
const formatTimer = (totalSec) => {
  if (!totalSec || totalSec < 0) totalSec = 0;
  const h = Math.floor(totalSec / 3600).toString().padStart(2, '0');
  const m = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
  const s = (totalSec % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
};

// Format cumulative task minutes nicely -> e.g. "1h 45m" or "30m"
const formatTotalTime = (totalMins) => {
  if (!totalMins || totalMins <= 0) return '0m';
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${mins}m`;
};
// Calculate required work minutes or allowed rest buffer
const calculatePace = (logsSubset, goalPercentStr, weightStr, isWeekly = false) => {
  let total = 0;
  let prod = 0;
  logsSubset.forEach(log => {
    total += log.duration_minutes;
    if (log.is_productive) {
      const w = log.weight !== undefined && log.weight !== null ? Number(log.weight) : 1.0;
      prod += (log.duration_minutes * w);
    }
  });

  const currentRatio = total > 0 ? (prod / total) : 0;
  const currentPercent = Math.round(currentRatio * 100);

  const rawGoal = parseInt(goalPercentStr, 10);
  if (isNaN(rawGoal) || rawGoal <= 0) {
    return {
      currentPercent,
      totalMinutes: total,
      status: 'unset',
      message: 'Enter a target percentage above to calculate your required work or rest.'
    };
  }

  const goalNum = Math.min(100, rawGoal);
  const goal = goalNum / 100;
  const weight = Math.min(1.0, Math.max(0.1, parseFloat(weightStr) || 1.0));

  if (total === 0) {
    return {
      currentPercent: 0,
      totalMinutes: 0,
      status: 'empty',
      message: 'No time logged yet. Start working to set your pace.'
    };
  }

  if (currentPercent >= goalNum) {
    const restMinutes = goal > 0 ? Math.floor((prod / goal) - total) : 0;
    return {
      currentPercent,
      totalMinutes: total,
      status: 'surplus',
      message: restMinutes > 0
        ? (isWeekly
            ? `7-Day goal met! You can take up to ${formatTotalTime(restMinutes)} of rest today without dropping below ${goalNum}%.`
            : `Today's goal achieved! You can take up to ${formatTotalTime(restMinutes)} of guilt-free rest.`)
        : `Right on target! Any rest will lower your average below ${goalNum}%.`
    };
  } else {
    if (weight <= goal) {
      return {
        currentPercent,
        totalMinutes: total,
        status: 'impossible',
        message: `At ${weight}x weight, work cannot raise your average to ${goalNum}%.`
      };
    }
    const neededMinutes = Math.ceil((goal * total - prod) / (weight - goal));
    return {
      currentPercent,
      totalMinutes: total,
      status: 'deficit',
      message: isWeekly
        ? `Action Needed Today: Log ${formatTotalTime(neededMinutes)} of work at ${weight}x today to bring the 7-day average to ${goalNum}%.`
        : `Need ${formatTotalTime(neededMinutes)} of work at ${weight}x today to reach ${goalNum}%.`
    };
  }
};
// Custom tooltip showing Productivity Index % & category breakdown
const DailyBarTooltip = ({ active, payload, label }) => {
  if (!active || !payload || !payload.length) return null;
  const dayData = payload[0]?.payload;
  const prodPercent = dayData?.prodPercent ?? 0;
  const hasLogs = dayData?._total > 0;

  return (
    <div className="bg-white p-3 rounded-xl shadow-lg border border-gray-100 text-xs min-w-[165px]">
      <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-gray-100">
        <span className="font-bold text-gray-700">{label}</span>
        <span className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] ${
          !hasLogs ? 'bg-gray-100 text-gray-500' :
          prodPercent >= 70 ? 'bg-emerald-50 text-emerald-700' :
          prodPercent >= 50 ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'
        }`}>
          {hasLogs ? `${prodPercent}% Prod` : 'No logs'}
        </span>
      </div>
      <div className="space-y-1">
        {payload
          .filter(p => !p.dataKey.startsWith('_') && p.dataKey !== 'prodPercent' && p.value > 0)
          .map((entry, idx) => (
            <div key={idx} className="flex justify-between items-center text-gray-600">
              <span className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                <span className="truncate max-w-[100px]">{entry.name}</span>
              </span>
              <span className="font-semibold text-gray-800">{entry.value}m</span>
            </div>
          ))}
        {hasLogs && (
          <div className="pt-1.5 mt-1 border-t border-gray-100 flex justify-between font-bold text-gray-700">
            <span>Total</span>
            <span>{dayData._total}m</span>
          </div>
        )}
      </div>
    </div>
  );
};

// One shared audio context avoids creating a browser audio engine every time an
// alarm ticks. Oscillator nodes are explicitly disconnected when they finish.
let alarmAudioContext = null;
let lastAlarmBeepAt = 0;

const playDigitalAlarmBeep = () => {
  try {
    const now = Date.now();
    if (now - lastAlarmBeepAt < 1_750) return;
    lastAlarmBeepAt = now;

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!alarmAudioContext || alarmAudioContext.state === 'closed') {
      alarmAudioContext = new AudioContextClass();
    }
    const audioCtx = alarmAudioContext;
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});

    const t0 = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();

    // Protective low-pass filter: prevents piercing/screeching frequencies in earbuds
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, t0);

    // Triangle wave has the acoustic body laptop speakers need to project clearly
    osc.type = 'triangle';

    // 3-Tone Ascending Chime: 1568 Hz -> 1760 Hz -> 2093 Hz
    osc.frequency.setValueAtTime(1568, t0);
    osc.frequency.setValueAtTime(1760, t0 + 0.13);
    osc.frequency.setValueAtTime(2093, t0 + 0.26);

    // Tone 1
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.65, t0 + 0.02);
    gain.gain.setValueAtTime(0.65, t0 + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);

    // Tone 2
    gain.gain.setValueAtTime(0.001, t0 + 0.13);
    gain.gain.linearRampToValueAtTime(0.70, t0 + 0.15);
    gain.gain.setValueAtTime(0.70, t0 + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.25);

    // Tone 3 (Sustained finishing chime)
    gain.gain.setValueAtTime(0.001, t0 + 0.26);
    gain.gain.linearRampToValueAtTime(0.75, t0 + 0.28);
    gain.gain.setValueAtTime(0.75, t0 + 0.38);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.48);

    // Chain: Oscillator -> Filter -> Gain -> Output
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(t0);
    osc.stop(t0 + 0.50);
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  } catch {}
};

// ISOLATED TIMER DISPLAY COMPONENT (Stopwatch)
function TimerDisplay({ isRunning, startTimestamp, accumulatedMs, className = '' }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const updateSeconds = () => {
      let totalMs = accumulatedMs;
      if (isRunning && startTimestamp) {
        totalMs += (Date.now() - startTimestamp);
      }
      setSeconds(Math.floor(totalMs / 1000));
    };

    updateSeconds();

    if (isRunning) {
      const interval = setInterval(updateSeconds, 1000);
      return () => clearInterval(interval);
    }
  }, [isRunning, startTimestamp, accumulatedMs]);

  return <span className={className}>{formatTimer(seconds)}</span>;
}

// ISOLATED CURRENT DATE & TIME (Clean, no clock icon, no "Current:" text)
function CurrentDateTime() {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const dateStr = now.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  const timeStr = now.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  });

  return (
    <div className="pt-2 mt-auto border-t border-gray-100 flex items-center justify-center text-[11px] font-mono font-semibold text-gray-600 select-none shrink-0">
      <span>{dateStr} • {timeStr}</span>
    </div>
  );
}

// ISOLATED IMMEDIATE ACTION CARD COMPONENT (Supports Countdown & Stopwatch Modes)
function CountdownCardItem({
  timer,
  provided,
  snapshot,
  categories,
  activeCategories,
  isEditing,
  editingTitle,
  setEditingTitle,
  editingMinutes,
  setEditingMinutes,
  editingCategoryId,
  setEditingCategoryId,
  editingWeight,
  setEditingWeight,
  onSave,
  onCancelEdit,
  onStartEdit,
  onToggleComplete,
  onToggleTimer,
  onStopAndLog,
  onManualLogCountdown,
  onRequestReset,
  onStopAlarm,
  onDelete,
  isStopwatchActive,
  isTimerRunning,
  startTimestamp,
  accumulatedMs,
  onStartStopwatch,
  onToggleGlobalTimer,
  onStopGlobalTimer,
  onManualLogImmediate
}) {
  const [now, setNow] = useState(Date.now());
  const isStopwatch = timer.mode === 'stopwatch';

  useEffect(() => {
    if (isStopwatch || !timer.isRunning || !timer.endTime) return;
    const interval = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(interval);
  }, [isStopwatch, timer.isRunning, timer.endTime]);

  const rawRem = !isStopwatch && timer.isRunning && timer.endTime
    ? Math.ceil((timer.endTime - now) / 1000)
    : timer.remainingSeconds;

  const isOvertime = !isStopwatch && (rawRem < 0 || (rawRem === 0 && timer.isRunning && timer.endTime && timer.endTime <= now));
  const currentRem = isOvertime ? 0 : Math.max(0, rawRem);
  const overtimeSecs = isOvertime ? Math.abs(rawRem) : 0;

  const progressPct = !isStopwatch && timer.totalSeconds > 0
    ? Math.min(100, Math.max(0, ((timer.totalSeconds - currentRem) / timer.totalSeconds) * 100))
    : 0;

  const hasElapsed = !isStopwatch && (timer.isRunning || currentRem < timer.totalSeconds || isOvertime);
  const totalElapsedNow = isOvertime ? timer.totalSeconds + overtimeSecs : Math.max(0, timer.totalSeconds - currentRem);
  const fullLimitMins = Math.max(1, Math.round(totalElapsedNow / 60));

  const catObj = categories.find(c => String(c.id) === String(timer.categoryId));
  const catName = catObj?.name || timer.categoryName || 'Uncategorized';
  const catColor = catObj?.color_code || timer.categoryColor || '#94a3b8';

  return (
    <div
      ref={provided.innerRef}
      {...provided.draggableProps}
      className={`p-5 rounded-2xl border transition-colors relative overflow-hidden ${
        snapshot.isDragging
          ? 'bg-amber-50/90 border-amber-400 shadow-2xl ring-2 ring-amber-300 z-50'
          : timer.isRinging
          ? 'bg-red-500 text-white border-red-600 shadow-lg'
          : (timer.isRunning || isStopwatchActive)
          ? 'bg-white border-amber-300 shadow-md ring-1 ring-amber-200'
          : timer.isCompleted
          ? 'bg-gray-50/60 border-gray-100 opacity-60'
          : 'bg-white border-gray-100 shadow-sm'
      }`}
    >
      {/* PROGRESS BAR UNDERLAY */}
      {!isStopwatch && !timer.isRinging && !timer.isCompleted && (
        <div
          className="absolute bottom-0 left-0 top-0 bg-amber-50/60 pointer-events-none"
          style={{ width: `${progressPct}%` }}
        />
      )}

      <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* DRAG HANDLE + CHECKBOX + TITLE / CATEGORY / WEIGHT */}
        <div className="flex items-start space-x-3 flex-1 min-w-0">
          <div
            {...provided.dragHandleProps}
            className={`cursor-grab active:cursor-grabbing p-1.5 rounded-lg transition-all shrink-0 mt-0.5 ${
              timer.isRinging ? 'hover:bg-white/20' : 'hover:bg-gray-100'
            }`}
            title="Click and drag to reorder"
          >
            <GripVertical
              className={`w-4 h-4 pointer-events-none ${
                timer.isRinging ? 'text-white' : 'text-gray-400 hover:text-gray-700'
              }`}
            />
          </div>

          <input
            type="checkbox"
            checked={Boolean(timer.isCompleted)}
            onChange={onToggleComplete}
            className="w-5 h-5 accent-emerald-600 rounded cursor-pointer shrink-0 mt-0.5"
            title={timer.isCompleted ? 'Uncheck to restore as active' : 'Check off as completed'}
          />

          <div className="flex-1 min-w-0 pr-2">
            {isEditing ? (
              <div className="space-y-2.5 mb-1 w-full bg-white/95 p-3 rounded-xl border border-blue-200 shadow-xs">
                <input
                  type="text"
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSave();
                    if (e.key === 'Escape') onCancelEdit();
                  }}
                  placeholder="Task title"
                  className="text-sm border border-blue-300 rounded-lg px-2.5 py-1 font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 w-full bg-white"
                  autoFocus
                />

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={editingCategoryId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setEditingCategoryId(nextId);
                      const picked = categories.find(c => String(c.id) === nextId);
                      if (picked) {
                        const defW = picked.default_weight !== undefined
                          ? picked.default_weight.toString()
                          : (picked.is_productive === 0 ? '0.0' : '1.0');
                        setEditingWeight(defW);
                      }
                    }}
                    className="text-xs border border-blue-300 rounded-lg px-2 py-1 font-semibold text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select Category</option>
                    {activeCategories.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>

                  <div className="flex items-center space-x-1.5 bg-gray-50 px-2 py-1 rounded-lg border border-gray-200">
                    <span className="text-[11px] font-semibold text-gray-500">Wt:</span>
                    <input
                      type="range"
                      min="0.0"
                      max="1.0"
                      step="0.1"
                      value={editingWeight}
                      onChange={(e) => setEditingWeight(e.target.value)}
                      className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 bg-gray-200"
                    />
                    <span className="text-[11px] font-mono font-bold text-blue-600 shrink-0">{editingWeight}x</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  {!isStopwatch ? (
                    <div className="flex items-center space-x-1.5">
                      <span className="text-xs text-gray-500 font-semibold">Limit:</span>
                      <input
                        type="number"
                        min="1"
                        max="720"
                        value={editingMinutes}
                        onChange={(e) => setEditingMinutes(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onSave();
                          if (e.key === 'Escape') onCancelEdit();
                        }}
                        className="text-xs border border-blue-300 rounded-lg px-2 py-1 font-bold text-gray-800 w-16 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono text-center"
                      />
                      <span className="text-xs text-gray-500 font-medium">mins</span>
                    </div>
                  ) : (
                    <span className="text-[11px] font-semibold text-emerald-600">Stopwatch Task</span>
                  )}

                  <div className="flex items-center space-x-1.5 ml-auto">
                    <button
                      onClick={onSave}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all flex items-center space-x-1 cursor-pointer shadow-sm"
                      title="Save changes"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                    <button
                      onClick={onCancelEdit}
                      className="p-1 bg-gray-100 text-gray-500 hover:bg-gray-200 rounded-lg transition-all cursor-pointer"
                      title="Cancel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-start space-x-1.5 group mb-1">
                  <h4
                    className={`font-bold text-base break-words leading-snug ${
                      timer.isRinging
                        ? 'text-white'
                        : timer.isCompleted
                        ? 'line-through text-gray-400'
                        : 'text-gray-800'
                    }`}
                  >
                    {timer.title}
                  </h4>
                  {!timer.isRinging && !timer.isCompleted && (
                    <button
                      onClick={onStartEdit}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-gray-400 hover:text-blue-600 transition-all rounded shrink-0 mt-0.5 cursor-pointer"
                      title="Edit title, category, weight or duration"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Metadata Badges: Category, Weight, Mode/Limit */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center space-x-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                      timer.isRinging ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: catColor }} />
                    <span>{catName}</span>
                  </span>

                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                      timer.isRinging ? 'bg-white/20 text-white' : 'bg-blue-50 text-blue-600'
                    }`}
                  >
                    {Number(timer.weight ?? 1.0).toFixed(1)}x
                  </span>

                  <span
                    className={`text-[11px] font-semibold ${
                      timer.isRinging
                        ? 'text-red-100'
                        : timer.isCompleted
                        ? 'text-emerald-600'
                        : isStopwatch
                        ? 'text-emerald-600'
                        : 'text-gray-400'
                    }`}
                  >
                    {timer.isCompleted
                      ? '✓ Completed'
                      : isStopwatch
                      ? '• Stopwatch'
                      : `• Limit: ${Math.round(timer.totalSeconds / 60)}m`}
                  </span>

                  {(isStopwatch || (timer.totalMinutesSpent || 0) > 0) && (
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center space-x-1 shrink-0 ${
                        timer.isRinging
                          ? 'bg-white/20 text-white'
                          : 'text-emerald-700 bg-emerald-50'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      <span>{formatTotalTime(timer.totalMinutesSpent || 0)} spent</span>
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* CLOCK DISPLAY (Shows live Overtime stopwatch during & after 2-min beep) */}
        {!isStopwatch && (
          <div className="text-center px-3 shrink-0">
            {timer.isRinging ? (
              <div className="flex flex-col items-center">
                <div className="flex items-center space-x-1.5">
                  <Bell className="w-4 h-4 text-white animate-bounce" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-red-100">TIME'S UP!</span>
                </div>
                <span className="font-mono text-2xl font-extrabold tracking-wider text-white">
                  +{formatTimer(overtimeSecs)}
                </span>
              </div>
            ) : isOvertime ? (
              <div className="flex flex-col items-center">
                <span className="font-mono text-3xl font-extrabold tracking-wider text-red-600">
                  +{formatTimer(overtimeSecs)}
                </span>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-red-500 bg-red-50 px-2 py-0.5 rounded-full mt-0.5">
                  Overtime
                </span>
              </div>
            ) : (
              <span
                className={`font-mono text-3xl font-extrabold tracking-wider ${
                  timer.isCompleted ? 'text-gray-400 line-through' : 'text-gray-800'
                }`}
              >
                {formatTimer(currentRem)}
              </span>
            )}
          </div>
        )}

        {/* CONTROLS */}
        <div className="flex items-center space-x-2 shrink-0">
          {isStopwatch ? (
            <>
              {isStopwatchActive ? (
                <div className="flex items-center space-x-2 bg-slate-900 text-white px-3 py-1.5 rounded-xl shadow-sm">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                  <TimerDisplay
                    isRunning={isTimerRunning}
                    startTimestamp={startTimestamp}
                    accumulatedMs={accumulatedMs}
                    className="font-mono text-xs font-bold tracking-wider"
                  />
                  <button
                    onClick={onToggleGlobalTimer}
                    className="p-1 hover:bg-white/20 rounded transition-all ml-1 cursor-pointer"
                    title={isTimerRunning ? 'Pause' : 'Resume'}
                  >
                    {isTimerRunning ? <Pause className="w-3.5 h-3.5 text-amber-400" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
                  </button>
                  <button
                    onClick={onStopGlobalTimer}
                    className="bg-emerald-500 hover:bg-emerald-600 text-white px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ml-1 cursor-pointer"
                    title="Stop & Save session"
                  >
                    Save
                  </button>
                </div>
              ) : (
                !timer.isCompleted && (
                  <>
                    <button
                      onClick={onStartStopwatch}
                      className="bg-emerald-500 hover:bg-emerald-600 text-white px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-sm cursor-pointer"
                      title="Start Global Stopwatch on this action"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Start Timer</span>
                    </button>
                    <button
                      onClick={onManualLogImmediate}
                      className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                      title="Manually log minutes"
                    >
                      Log Minutes
                    </button>
                  </>
                )
              )}
            </>
          ) : timer.isRinging ? (
            <div className="flex items-center space-x-2">
              <button
                onClick={() => onStopAndLog(rawRem)}
                className="bg-white text-emerald-700 hover:bg-emerald-50 py-2 px-3.5 rounded-xl font-extrabold text-xs uppercase tracking-wider flex items-center space-x-1.5 transition-all shadow cursor-pointer"
                title="Stop alarm and log completed time (Press Enter)"
              >
                <CheckCircle className="w-4 h-4" />
                <span>Stop & Log ({fullLimitMins}m)</span>
              </button>
              <button
                onClick={onStopAlarm}
                className="bg-red-700/80 text-white hover:bg-red-800 py-2 px-3 rounded-xl font-bold text-xs flex items-center space-x-1 transition-all cursor-pointer"
                title="Stop alarm without logging"
              >
                <BellOff className="w-4 h-4" />
                <span>Dismiss</span>
              </button>
            </div>
          ) : (
            <>
              {!timer.isCompleted && (
                <button
                  onClick={onToggleTimer}
                  className={`py-2 px-3.5 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-sm cursor-pointer ${
                    timer.isRunning
                      ? 'bg-amber-500 hover:bg-amber-600 text-white'
                      : 'bg-gray-900 hover:bg-black text-white'
                  }`}
                >
                  {timer.isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{timer.isRunning ? 'Pause' : 'Start'}</span>
                </button>
              )}

              {!timer.isCompleted && hasElapsed && (
                <button
                  onClick={() => onStopAndLog(rawRem)}
                  className="bg-blue-600 hover:bg-blue-700 text-white py-2 px-3 rounded-xl text-xs font-bold flex items-center space-x-1 transition-all shadow-sm cursor-pointer"
                  title="Log elapsed time and shrink remaining limit"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Stop & Log</span>
                </button>
              )}

              {!timer.isCompleted && (
                <button
                  onClick={() => onManualLogCountdown(currentRem)}
                  className="bg-gray-100 hover:bg-gray-200 text-gray-700 py-2 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                  title="Manually log minutes (subtracts from timer limit)"
                >
                  Log
                </button>
              )}

              <button
                onClick={onRequestReset}
                className="p-2 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl transition-all cursor-pointer"
                title="Reset countdown"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <button
            onClick={onDelete}
            className={`p-2 rounded-xl transition-all cursor-pointer ${
              timer.isRinging
                ? 'text-red-100 hover:bg-white/20'
                : 'text-gray-400 hover:text-red-600 hover:bg-red-50'
            }`}
            title="Delete immediate action"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function App() {
  // Resizable Proportion Card Height State (Saved permanently)
  const [propCardHeight, setPropCardHeight] = useState(() => {
    const saved = localStorage.getItem('focusflow_prop_card_height');
    return saved ? Math.max(380, Math.min(800, Number(saved))) : 440;
  });

  const handleResizeMouseDown = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = propCardHeight;

    const onMouseMove = (moveEvent) => {
      const delta = moveEvent.clientY - startY;
      const newH = Math.max(380, Math.min(800, startH + delta));
      setPropCardHeight(newH);
    };

    const onMouseUp = (upEvent) => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      const finalDelta = upEvent.clientY - startY;
      const finalH = Math.max(380, Math.min(800, startH + finalDelta));
      localStorage.setItem('focusflow_prop_card_height', String(finalH));
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Navigation State
  const [activeTab, setActiveTab] = useState('dashboard');

  // Data States
  const [categories, setCategories] = useState([]);
  const [logs, setLogs] = useState([]);
  const [weekLogs, setWeekLogs] = useState([]);
  const [tasks, setTasks] = useState([]);

  // Productivity Goal States (saved permanently in localStorage)
  const [dailyGoal, setDailyGoal] = useState(() => localStorage.getItem('focusflow_daily_goal') || '60');
  const [weeklyGoal, setWeeklyGoal] = useState(() => localStorage.getItem('focusflow_weekly_goal') || '60');
  const [targetWeight, setTargetWeight] = useState('1.0');
  const [paceMode, setPaceMode] = useState(() => localStorage.getItem('focusflow_pace_mode') || 'today');

  useEffect(() => {
    localStorage.setItem('focusflow_pace_mode', paceMode);
  }, [paceMode]);

  useEffect(() => {
    localStorage.setItem('focusflow_daily_goal', dailyGoal);
  }, [dailyGoal]);

  useEffect(() => {
    localStorage.setItem('focusflow_weekly_goal', weeklyGoal);
  }, [weeklyGoal]);
  const [analytics, setAnalytics] = useState({
    totalMinutes: 0,
    productiveMinutes: 0,
    productivityRatio: 0,
    focusBlocks: 0,
    consistencyScore: null,
    momentumScore: 0,
    dailyBreakdown: {},
    heatmapBreakdown: {}
  });

  // IMMEDIATE ACTION TIMERS STATE (Countdown + Stopwatch items, Offline-First + SQLite)
  const [countdownTimers, setCountdownTimers] = useState(() => {
    try {
      const saved = localStorage.getItem('focus_countdown_timers');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((t, idx) => {
            const totalSecs = t.totalSeconds ?? t.total_seconds ?? 1500;
            const isSw = t.mode === 'stopwatch' || totalSecs <= 0;
            const isDone = Boolean(t.isCompleted || t.is_completed);
            const keepRunning = !isSw && !isDone && Boolean(t.isRunning) && Number.isFinite(t.endTime);
            const expiredWhileClosed = keepRunning && t.endTime <= Date.now();
            const savedAlarmDone = Boolean(t.alarmDone);
            const shouldRing = !isSw && !isDone && !savedAlarmDone && (Boolean(t.isRinging) || expiredWhileClosed);

            return {
              id: String(t.id),
              title: t.title,
              mode: isSw ? 'stopwatch' : 'countdown',
              categoryId: t.categoryId || t.category_id || null,
              categoryName: t.categoryName || t.category_name || null,
              categoryColor: t.categoryColor || t.category_color || null,
              weight: t.weight !== undefined && t.weight !== null ? Number(t.weight) : 1.0,
              totalSeconds: isSw ? 0 : totalSecs,
              remainingSeconds: isSw ? 0 : (expiredWhileClosed ? 0 : (t.remainingSeconds ?? t.remaining_seconds ?? 1500)),
              totalMinutesSpent: t.totalMinutesSpent ?? t.total_minutes_spent ?? 0,
              isCompleted: isDone,
              order: Number.isFinite(t.order) ? t.order : (t.position || idx),
              isRunning: keepRunning,
              endTime: keepRunning ? t.endTime : null,
              isRinging: shouldRing,
              ringStartTime: shouldRing ? Date.now() : null,
              alarmDone: savedAlarmDone
            };
          });
        }
      }
    } catch {}
    return [
      { id: '1', title: 'Quick 25m Focus Sprint', mode: 'countdown', categoryId: null, weight: 1.0, totalSeconds: 25 * 60, remainingSeconds: 25 * 60, isRunning: false, isRinging: false, isCompleted: false, order: 0 }
    ];
  });

  const [newCountdownTitle, setNewCountdownTitle] = useState('');
  const [newCountdownMinutes, setNewCountdownMinutes] = useState('25');
  const [newCountdownMode, setNewCountdownMode] = useState('countdown'); // 'countdown' | 'stopwatch'
  const [newCountdownCategoryId, setNewCountdownCategoryId] = useState('');
  const [newCountdownWeight, setNewCountdownWeight] = useState('1.0');
  const [immediateNotice, setImmediateNotice] = useState('');
  const [countdownLogModal, setCountdownLogModal] = useState(null);

  // Immediate Action Editing State
  const [editingCountdownId, setEditingCountdownId] = useState(null);
  const [editingCountdownTitle, setEditingCountdownTitle] = useState('');
  const [editingCountdownMinutes, setEditingCountdownMinutes] = useState('25');
  const [editingCountdownCategoryId, setEditingCountdownCategoryId] = useState('');
  const [editingCountdownWeight, setEditingCountdownWeight] = useState('1.0');

  // Category Weight Editing State
  const [editingCatId, setEditingCatId] = useState(null);
  const [editingCatWeight, setEditingCatWeight] = useState('1.0');
  const [showPieDetails, setShowPieDetails] = useState(false);
  const [copiedProportion, setCopiedProportion] = useState(false);
  const [copiedImmediate, setCopiedImmediate] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Fetch countdown timers from SQLite with Offline Fallback
  const fetchCountdownTimers = useCallback(async () => {
    try {
      const res = await fetch('http://localhost:5000/api/countdowns');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          // Read cached timers from local storage
          const localSaved = JSON.parse(localStorage.getItem('focus_countdown_timers') || '[]');
          const localMap = new Map(localSaved.map(t => [String(t.id), t]));

          const formatted = data.map(t => {
            const local = localMap.get(String(t.id));
            const isStopwatchItem = t.mode === 'stopwatch' || t.total_seconds <= 0 || local?.mode === 'stopwatch';
            const isDone = Boolean(t.is_completed);
            const sameLimit = local && local.totalSeconds === t.total_seconds;
            const keepRunning = !isStopwatchItem && !isDone && sameLimit && Boolean(local.isRunning) && Number.isFinite(local.endTime);
            const expiredWhileClosed = keepRunning && local.endTime <= Date.now();
            const savedAlarmDone = sameLimit ? Boolean(local.alarmDone) : false;
            const shouldRing = !isStopwatchItem && !isDone && !savedAlarmDone && (Boolean(local?.isRinging) || expiredWhileClosed);

            const rem = isStopwatchItem
              ? 0
              : expiredWhileClosed
              ? 0
              : (sameLimit && Number.isFinite(local.remainingSeconds))
              ? local.remainingSeconds
              : t.remaining_seconds;

            return {
              id: String(t.id),
              title: t.title,
              mode: isStopwatchItem ? 'stopwatch' : 'countdown',
              categoryId: t.category_id ?? local?.categoryId ?? null,
              categoryName: t.category_name ?? local?.categoryName ?? null,
              categoryColor: t.category_color ?? local?.categoryColor ?? null,
              weight: t.weight !== undefined && t.weight !== null ? Number(t.weight) : (local?.weight ?? 1.0),
              totalSeconds: isStopwatchItem ? 0 : t.total_seconds,
              remainingSeconds: rem,
              totalMinutesSpent: Number(t.total_minutes_spent || 0),
              isCompleted: isDone,
              order: t.position,
              isRunning: keepRunning,
              endTime: keepRunning ? local.endTime : null,
              isRinging: shouldRing,
              ringStartTime: shouldRing ? (local?.isRinging && local?.ringStartTime ? local.ringStartTime : Date.now()) : null,
              alarmDone: savedAlarmDone
            };
          });

          setCountdownTimers(formatted);
          localStorage.setItem('focus_countdown_timers', JSON.stringify(formatted));

          // Sync any paused remaining time or auto-healed mode back to SQLite
          formatted.forEach(t => {
            const dbRow = data.find(d => String(d.id) === t.id);
            if (dbRow && !t.isRunning && !t.isRinging && (dbRow.remaining_seconds !== t.remainingSeconds || dbRow.mode !== t.mode)) {
              fetch('http://localhost:5000/api/countdowns', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  id: t.id,
                  title: t.title,
                  total_seconds: t.totalSeconds,
                  remaining_seconds: t.remainingSeconds,
                  is_completed: t.isCompleted ? 1 : 0,
                  position: t.order ?? 0,
                  mode: t.mode,
                  category_id: t.categoryId,
                  weight: t.weight
                })
              }).catch(() => {});
            }
          });
          return;
        }

        // If backend database is empty but we have local timers, push them to SQLite
        const localSaved = JSON.parse(localStorage.getItem('focus_countdown_timers') || '[]');
        if (Array.isArray(localSaved) && localSaved.length > 0) {
          for (let i = 0; i < localSaved.length; i++) {
            const t = localSaved[i];
            await fetch('http://localhost:5000/api/countdowns', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: String(t.id),
                title: t.title,
                total_seconds: t.totalSeconds ?? t.total_seconds ?? 1500,
                remaining_seconds: t.remainingSeconds ?? t.remaining_seconds ?? 1500,
                is_completed: t.isCompleted ? 1 : 0,
                position: i,
                mode: t.mode === 'stopwatch' ? 'stopwatch' : 'countdown',
                category_id: t.categoryId || t.category_id || null,
                weight: t.weight !== undefined ? Number(t.weight) : 1.0
              })
            }).catch(() => {});
          }
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchCountdownTimers();
  }, [fetchCountdownTimers]);

  // Mirror any changes to local cache immediately (including empty array when all are deleted)
  useEffect(() => {
    localStorage.setItem('focus_countdown_timers', JSON.stringify(countdownTimers));
  }, [countdownTimers]);

  // The audio engine is shared while the app is mounted, then explicitly
  // released when navigating away or when the component is replaced in dev.
  useEffect(() => () => {
    const context = alarmAudioContext;
    alarmAudioContext = null;
    if (context && context.state !== 'closed') {
      context.close().catch(() => {});
    }
  }, []);

  // ZERO-OVERHEAD WORKER ALARM WATCHDOG
  // Only updates App state when an alarm actually rings or auto-mutes (0 root re-renders while ticking)
  const timersRef = useRef(countdownTimers);
  timersRef.current = countdownTimers;
  const lastCountdownIdRef = useRef(null);
  const toggleCountdownTimerRef = useRef(null);

  useEffect(() => {
    const triggerDesktopNotification = (timerTitle) => {
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification("FocusFlow - Time's Up! ⏰", {
            body: `"${timerTitle}" sprint has completed.`,
            tag: 'focusflow-timer'
          });
        }
      } catch {}
    };

    const checkAlarms = () => {
      const now = Date.now();
      const currentTimers = timersRef.current;
      const anyRinging = currentTimers.some(t => t.isRinging);

      // 1. Trigger 2-min alarm once when a running countdown reaches 0 (keeps running into overtime!)
      const expiredTimer = currentTimers.find(
        t => t.mode !== 'stopwatch' && t.isRunning && t.endTime && t.endTime <= now && !t.isRinging && !t.alarmDone
      );
      if (expiredTimer) {
        playDigitalAlarmBeep();
        triggerDesktopNotification(expiredTimer.title);

        setCountdownTimers(prev => prev.map(t => t.id === expiredTimer.id ? {
          ...t,
          remainingSeconds: 0,
          isRinging: true,
          ringStartTime: now,
          alarmDone: false
        } : t));
        return;
      }

      // 2. Play beep for 2 minutes, then auto-mute while overtime stopwatch keeps running
      if (anyRinging) {
        playDigitalAlarmBeep();
        const shouldMute = currentTimers.some(t => t.isRinging && (now - (t.ringStartTime || now)) >= 120000);
        if (shouldMute) {
          setCountdownTimers(prev => prev.map(t =>
            (t.isRinging && (now - (t.ringStartTime || now)) >= 120000)
              ? { ...t, isRinging: false, alarmDone: true }
              : t
          ));
        }
        document.title = document.title.startsWith('⏰') ? 'FocusFlow' : "⏰ TIME'S UP! - FocusFlow";
      } else if (document.title !== 'FocusFlow') {
        document.title = 'FocusFlow';
      }
    };

    const workerBlob = new Blob([`
      let timer = null;
      self.onmessage = function(e) {
        if (e.data === 'START') {
          if (!timer) timer = setInterval(() => self.postMessage('TICK'), 1000);
        } else if (e.data === 'STOP') {
          if (timer) { clearInterval(timer); timer = null; }
        }
      };
    `], { type: 'application/javascript' });

    const workerUrl = URL.createObjectURL(workerBlob);
    const worker = new Worker(workerUrl);
    URL.revokeObjectURL(workerUrl);

    worker.onmessage = () => checkAlarms();
    worker.postMessage('START');

    const handleSync = () => {
      if (document.visibilityState === 'visible') checkAlarms();
    };

    document.addEventListener('visibilitychange', handleSync);
    window.addEventListener('focus', handleSync);

    return () => {
      worker.postMessage('STOP');
      worker.terminate();
      document.removeEventListener('visibilitychange', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const handleAddCountdownTimer = async (e) => {
    e.preventDefault();
    if (!newCountdownTitle.trim()) return;
    if (!newCountdownCategoryId) return alert("Please select a category.");
    if (countdownTimers.length >= 50) return alert('Please remove an item before adding another one.');

    const isStopwatch = newCountdownMode === 'stopwatch';
    let totalSecs = 0;
    if (!isStopwatch) {
      const mins = parseInt(newCountdownMinutes, 10);
      if (isNaN(mins) || mins <= 0) return alert("Please enter a valid duration in minutes.");
      totalSecs = mins * 60;
    }

    const parsedWeight = parseFloat(newCountdownWeight);
    const weightVal = Number.isFinite(parsedWeight) ? Math.min(1, Math.max(0, parsedWeight)) : 1.0;
    const catIdNum = Number(newCountdownCategoryId);

    const currentList = Array.from(timersRef.current);
    const activeItems = currentList.filter(t => !t.isCompleted);
    const completedItems = currentList.filter(t => t.isCompleted);

    const timerItem = {
      id: Date.now().toString(),
      title: newCountdownTitle.trim(),
      mode: newCountdownMode,
      categoryId: catIdNum,
      weight: weightVal,
      totalSeconds: totalSecs,
      remainingSeconds: totalSecs,
      isRunning: false,
      isRinging: false,
      isCompleted: false,
      order: activeItems.length
    };

    // 1. Instantly append at the end of active items (before completed items)
    const updatedList = [
      ...activeItems.map((t, idx) => ({ ...t, order: idx })),
      timerItem,
      ...completedItems.map((t, idx) => ({ ...t, order: activeItems.length + 1 + idx }))
    ];

    setCountdownTimers(updatedList);
    localStorage.setItem('focus_countdown_timers', JSON.stringify(updatedList));

    setNewCountdownTitle('');
    setNewCountdownMinutes('25');

    // 2. Sync new item + positions to SQLite in background
    try {
      await fetch('http://localhost:5000/api/countdowns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: timerItem.id,
          title: timerItem.title,
          total_seconds: timerItem.totalSeconds,
          remaining_seconds: timerItem.remainingSeconds,
          is_completed: 0,
          position: timerItem.order,
          mode: timerItem.mode,
          category_id: timerItem.categoryId,
          weight: timerItem.weight
        })
      });
      if (updatedList.length > 1) {
        await fetch('http://localhost:5000/api/countdowns/reorder', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            timerOrders: updatedList.map((item, idx) => ({ id: item.id, position: idx }))
          })
        });
      }
    } catch {}
  };

  // Toggle Immediate Action completion
  const toggleCountdownComplete = async (id) => {
    const timer = countdownTimers.find(t => t.id === id);
    if (!timer) return;
    const nextCompleted = !timer.isCompleted;
    const nextRemaining = (!nextCompleted && timer.mode !== 'stopwatch' && timer.remainingSeconds <= 0)
      ? timer.totalSeconds
      : timer.remainingSeconds;

    setCountdownTimers(prev => {
      const updated = prev.map(t => {
        if (t.id === id) {
          return {
            ...t,
            isCompleted: nextCompleted,
            remainingSeconds: nextRemaining,
            endTime: null,
            isRunning: false,
            isRinging: false
          };
        }
        return t;
      });
      return updated.sort((a, b) => (a.isCompleted ? 1 : 0) - (b.isCompleted ? 1 : 0) || a.order - b.order);
    });

    try {
      await fetch('http://localhost:5000/api/countdowns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: timer.id,
          title: timer.title,
          total_seconds: timer.totalSeconds,
          remaining_seconds: nextRemaining,
          is_completed: nextCompleted ? 1 : 0,
          position: timer.order,
          mode: timer.mode || 'countdown',
          category_id: timer.categoryId || null,
          weight: timer.weight ?? 1.0
        })
      });
    } catch (err) {
      console.error("Error toggling timer state:", err);
    }
  };


  // Safe Reset Request with in-app confirmation
  const requestResetCountdown = (timer) => {
    setResetConfirmModal({
      type: 'countdown',
      id: timer.id,
      title: 'Reset Countdown Timer',
      message: `Reset "${timer.title}" back to ${Math.round(timer.totalSeconds / 60)} minutes?`
    });
  };

  const startEditingCountdown = (timer) => {
    setEditingCountdownId(timer.id);
    setEditingCountdownTitle(timer.title);
    setEditingCountdownMinutes(Math.max(1, Math.round(timer.totalSeconds / 60)).toString());
    setEditingCountdownCategoryId(timer.categoryId ? String(timer.categoryId) : '');
    setEditingCountdownWeight(timer.weight !== undefined ? String(timer.weight) : '1.0');
  };

  const saveCountdownTimer = async (id) => {
    if (!editingCountdownTitle.trim()) return;
    const targetTimer = countdownTimers.find(t => t.id === id);
    const isStopwatch = targetTimer?.mode === 'stopwatch';

    let newTotalSeconds = 0;
    let newRem = 0;
    let durationChanged = false;

    if (!isStopwatch) {
      const mins = parseInt(editingCountdownMinutes, 10);
      if (isNaN(mins) || mins <= 0) {
        alert("Please enter a valid duration in minutes.");
        return;
      }
      newTotalSeconds = mins * 60;
      durationChanged = targetTimer ? targetTimer.totalSeconds !== newTotalSeconds : false;
      newRem = durationChanged ? newTotalSeconds : (targetTimer?.remainingSeconds ?? newTotalSeconds);
    }

    const catIdNum = editingCountdownCategoryId ? Number(editingCountdownCategoryId) : (targetTimer?.categoryId ?? null);
    const parsedW = parseFloat(editingCountdownWeight);
    const weightVal = Number.isFinite(parsedW) ? Math.min(1, Math.max(0, parsedW)) : 1.0;

    setCountdownTimers(prev =>
      prev.map(t => {
        if (t.id === id) {
          return {
            ...t,
            title: editingCountdownTitle.trim(),
            categoryId: catIdNum,
            weight: weightVal,
            totalSeconds: newTotalSeconds,
            remainingSeconds: newRem,
            endTime: null,
            isRunning: durationChanged ? false : t.isRunning,
            isRinging: false,
            isCompleted: durationChanged ? false : t.isCompleted
          };
        }
        return t;
      })
    );

    try {
      await fetch('http://localhost:5000/api/countdowns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: String(id),
          title: editingCountdownTitle.trim(),
          total_seconds: newTotalSeconds,
          remaining_seconds: newRem,
          is_completed: targetTimer?.isCompleted ? 1 : 0,
          position: targetTimer?.order ?? 0,
          mode: targetTimer?.mode || 'countdown',
          category_id: catIdNum,
          weight: weightVal
        })
      });
    } catch {}

    setEditingCountdownId(null);
    setEditingCountdownTitle('');
    setEditingCountdownMinutes('25');
    setEditingCountdownCategoryId('');
    setEditingCountdownWeight('1.0');
  };

  const toggleCountdownTimer = async (id) => {
    const target = timersRef.current.find(t => t.id === id);
    if (!target || target.mode === 'stopwatch') return;
    lastCountdownIdRef.current = id;
    const willRun = !target.isRunning;

    let updatedRemaining = target.remainingSeconds;

    if (willRun) {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
      const rem = target.remainingSeconds === 0 ? target.totalSeconds : target.remainingSeconds;
      const targetEnd = Date.now() + (rem * 1000);
      setCountdownTimers(prev =>
        prev.map(t => t.id === id ? {
          ...t,
          remainingSeconds: rem,
          endTime: targetEnd,
          isRunning: true,
          isRinging: false,
          ringStartTime: null,
          alarmDone: rem > 0 ? false : Boolean(t.alarmDone)
        } : t)
      );
    } else {
      const now = Date.now();
      updatedRemaining = target.endTime
        ? Math.ceil((target.endTime - now) / 1000)
        : target.remainingSeconds;

      setCountdownTimers(prev =>
        prev.map(t => t.id === id ? {
          ...t,
          remainingSeconds: updatedRemaining,
          endTime: null,
          isRunning: false,
          isRinging: false,
          alarmDone: updatedRemaining <= 0 ? true : Boolean(t.alarmDone)
        } : t)
      );

      try {
        await fetch('http://localhost:5000/api/countdowns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: String(target.id),
            title: target.title,
            total_seconds: target.totalSeconds,
            remaining_seconds: updatedRemaining,
            is_completed: target.isCompleted ? 1 : 0,
            position: target.order ?? 0,
            mode: target.mode || 'countdown',
            category_id: target.categoryId || null,
            weight: target.weight ?? 1.0
          })
        });
      } catch {}
    }
  };
  toggleCountdownTimerRef.current = toggleCountdownTimer;

  const resetCountdownTimer = async (id) => {
    const target = countdownTimers.find(t => t.id === id);
    setCountdownTimers(prev =>
      prev.map(t => t.id === id ? {
        ...t,
        remainingSeconds: t.totalSeconds,
        endTime: null,
        isRunning: false,
        isRinging: false,
        ringStartTime: null,
        alarmDone: false
      } : t)
    );

    if (target) {
      try {
        await fetch('http://localhost:5000/api/countdowns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: String(target.id),
            title: target.title,
            total_seconds: target.totalSeconds,
            remaining_seconds: target.totalSeconds,
            is_completed: target.isCompleted ? 1 : 0,
            position: target.order ?? 0,
            mode: target.mode || 'countdown',
            category_id: target.categoryId || null,
            weight: target.weight ?? 1.0
          })
        });
      } catch {}
    }
  };

  const stopCountdownAlarm = (id) => {
    setCountdownTimers(prev =>
      prev.map(t => t.id === id ? { ...t, isRinging: false, alarmDone: true } : t)
    );
  };

  const deleteCountdownTimer = async (id) => {
    if (!window.confirm("Delete this countdown timer?")) return;
    setCountdownTimers(prev => prev.filter(t => t.id !== id));
    try {
      await fetch(`http://localhost:5000/api/countdowns/${id}`, { method: 'DELETE' });
    } catch (err) {
      console.error("Error deleting countdown timer:", err);
    }
  };

  // CATEGORY WEIGHT EDITING HANDLERS
  const startEditingCategory = (cat) => {
    setEditingCatId(cat.id);
    const currentW = cat.default_weight !== undefined 
      ? cat.default_weight.toString() 
      : (cat.is_productive === 1 ? '1.0' : '0.0');
    setEditingCatWeight(currentW);
  };

  const saveCategoryWeight = async (catId) => {
    const weightNum = parseFloat(editingCatWeight);
    if (isNaN(weightNum)) return;

    setCategories(prev =>
      prev.map(c => c.id === catId ? { ...c, default_weight: weightNum } : c)
    );
    setEditingCatId(null);

    try {
      const res = await fetch(`http://localhost:5000/api/categories/${catId}/weight`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ default_weight: weightNum })
      });
      if (!res.ok) {
        fetchAllData();
      }
    } catch (err) {
      console.error("Error updating category weight:", err);
      fetchAllData();
    }
  };

  // Task Editing States
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [editingTaskTitle, setEditingTaskTitle] = useState('');

  // Timer States
  const [timerCategory, setTimerCategory] = useState(null);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [shortSessionModal, setShortSessionModal] = useState(null);
  const [saveConfirmModal, setSaveConfirmModal] = useState(null);
  const [resetConfirmModal, setResetConfirmModal] = useState(null);
  const [clearCompletedModal, setClearCompletedModal] = useState(null);
  const accumulatedMsRef = useRef(0);
  const startTimestampRef = useRef(null);
  const activeTaskRef = useRef(null);
  const toggleTimerRef = useRef(null);

  // Manual Log Entry State
  const [manualForm, setManualForm] = useState({
    category_id: '',
    duration_minutes: '',
    date: formatLocalDate(new Date()),
    notes: '',
    weight: '1.0'
  });

  // Task Creation State
  const [taskForm, setTaskForm] = useState({
    title: '',
    category_id: '',
    weight: '1.0'
  });

  // Custom Category Creation State
  const [categoryForm, setCategoryForm] = useState({
    name: '',
    is_productive: true,
    color_code: '#3b82f6',
    default_weight: '1.0'
  });

  // Reminders & Date Range States
  const [missingDays, setMissingDays] = useState([]);
  const [skippedDays, setSkippedDays] = useState([]);
  const [dateRange, setDateRange] = useState({
    startDate: getDaysAgoDate(6),
    endDate: getDaysAgoDate(0)
  });

  function getDaysAgoDate(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return formatLocalDate(d);
  }

  // Dynamic label for Proportion Distribution based on active date range
  const dateRangeLabel = useMemo(() => {
    const today = getDaysAgoDate(0);
    const sevenDays = getDaysAgoDate(6);
    const thirtyDays = getDaysAgoDate(29);

    if (dateRange.startDate === today && dateRange.endDate === today) {
      return '(Today)';
    }
    if (dateRange.startDate === sevenDays && dateRange.endDate === today) {
      return '(Last 7 Days)';
    }
    if (dateRange.startDate === thirtyDays && dateRange.endDate === today) {
      return '(Last 30 Days)';
    }
    return `(${dateRange.startDate} to ${dateRange.endDate})`;
  }, [dateRange]);

  // DATA FETCHING
  const formDefaultsInitRef = useRef(false);
  const fetchRetryRef = useRef(0);
  const fetchAllData = useCallback(async (signal) => {
    try {
      const [catRes, logsRes, tasksRes, anaRes, last7DaysLogs, oldestLogRes, skippedDaysRes] = await Promise.all([
        fetch('http://localhost:5000/api/categories', { signal }),
        fetch(`http://localhost:5000/api/logs?startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`, { signal }),
        fetch('http://localhost:5000/api/tasks', { signal }),
        fetch(`http://localhost:5000/api/analytics?startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`, { signal }),
        fetch(`http://localhost:5000/api/logs?startDate=${getDaysAgoDate(6)}&endDate=${getDaysAgoDate(0)}`, { signal }),
        fetch('http://localhost:5000/api/logs/oldest', { signal }),
        fetch('http://localhost:5000/api/skipped-days', { signal })
      ]);
      if (![catRes, logsRes, tasksRes, anaRes, last7DaysLogs, oldestLogRes, skippedDaysRes].every(res => res.ok)) {
        throw new Error('Failed to load dashboard data');
      }

      const catData = await catRes.json();
      setCategories(catData);

      const activeCats = catData.filter(c => c.is_active === 1);
      if (activeCats.length > 0 && !formDefaultsInitRef.current) {
        formDefaultsInitRef.current = true;
        const firstCat = activeCats[0];
        const defW = firstCat.default_weight !== undefined ? firstCat.default_weight.toString() : '1.0';
        setManualForm(prev => prev.category_id ? prev : { ...prev, category_id: firstCat.id.toString(), weight: defW });
        setTaskForm(prev => prev.category_id ? prev : { ...prev, category_id: firstCat.id.toString(), weight: defW });
        setNewCountdownCategoryId(prev => {
          if (prev) return prev;
          setNewCountdownWeight(defW);
          return firstCat.id.toString();
        });
      }

      const logsData = await logsRes.json();
      setLogs(logsData);

      const tasksData = await tasksRes.json();
      setTasks(tasksData);

      const anaData = await anaRes.json();
      setAnalytics(anaData);

      const last7DaysData = await last7DaysLogs.json();
      setWeekLogs(last7DaysData);
      const oldestLog = await oldestLogRes.json();
      const savedSkippedDays = await skippedDaysRes.json();
      const oldestLogDate = oldestLog?.date || null;

      const loggedDates = new Set(last7DaysData.map(log => log.date));
      const skippedDatesSet = new Set(savedSkippedDays.map(day => day.date));
      const missing = [];

      if (oldestLogDate) {
        for (let i = 1; i < 7; i++) {
          const dateStr = getDaysAgoDate(i);
          if (dateStr >= oldestLogDate && !loggedDates.has(dateStr) && !skippedDatesSet.has(dateStr)) {
            missing.push(dateStr);
          }
        }
      }
      setSkippedDays(savedSkippedDays);
      setMissingDays(missing.reverse());
      fetchRetryRef.current = 0;

    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error("Error loading application data:", err);
      if (signal && !signal.aborted && fetchRetryRef.current < 3) {
        fetchRetryRef.current += 1;
        const retryTimer = setTimeout(() => {
          if (!signal.aborted) fetchAllData(signal);
        }, 1500);
        signal.addEventListener('abort', () => clearTimeout(retryTimer), { once: true });
      }
    }
  }, [dateRange.endDate, dateRange.startDate]);

  const fetchTimerState = async (signal) => {
    try {
      const res = await fetch('http://localhost:5000/api/timer', { signal });
      const data = await res.json();

      const accumulatedMs = Number.isFinite(data.accumulated_ms)
        ? data.accumulated_ms
        : (data.accumulated_minutes || 0) * 60 * 1000;
      if (data.is_running === 1 || accumulatedMs > 0) {
        let resolvedTask = data.task_id
          ? { id: data.task_id, title: data.task_title || 'Tracked task', weight: data.task_weight }
          : data.immediate_id
          ? { immediateId: data.immediate_id, title: data.task_title || 'Immediate action', weight: data.task_weight }
          : null;

        if (!resolvedTask) {
          try {
            const cached = JSON.parse(localStorage.getItem('focusflow_active_task') || 'null');
            if (cached && (cached.immediateId || cached.id)) {
              resolvedTask = cached;
            }
          } catch {}
        }

        accumulatedMsRef.current = accumulatedMs;
        activeTaskRef.current = resolvedTask;
        if (data.is_running === 1) {
          startTimestampRef.current = new Date(data.start_time).getTime();
        }

        setTimerCategory(data.category_id);
        setIsTimerRunning(data.is_running === 1);
      } else {
        localStorage.removeItem('focusflow_active_task');
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error("Error loading timer state:", err);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchAllData(controller.signal);
    return () => controller.abort();
  }, [fetchAllData]);

  useEffect(() => {
    const controller = new AbortController();
    fetchTimerState(controller.signal);
    return () => controller.abort();
  }, []);

  // Spacebar Shortcut (Pauses/Resumes running Countdown OR Global Stopwatch)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code !== 'Space') return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (shortSessionModal || saveConfirmModal || resetConfirmModal || countdownLogModal || clearCompletedModal) return;

      // 1. If a countdown timer is running, pause it
      const runningCountdown = timersRef.current.find(t => t.mode !== 'stopwatch' && t.isRunning);
      if (runningCountdown) {
        e.preventDefault();
        toggleCountdownTimerRef.current?.(runningCountdown.id);
        return;
      }

      // 2. If on Immediate Action tab and no global stopwatch is active, resume last paused countdown
      if (activeTab === 'countdowns' && !timerCategory && lastCountdownIdRef.current) {
        const lastTimer = timersRef.current.find(
          t => t.id === lastCountdownIdRef.current && t.mode !== 'stopwatch' && !t.isCompleted && !t.isRinging
        );
        if (lastTimer) {
          e.preventDefault();
          toggleCountdownTimerRef.current?.(lastTimer.id);
          return;
        }
      }

      // 3. Otherwise toggle global stopwatch
      if (timerCategory) {
        e.preventDefault();
        toggleTimerRef.current?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [timerCategory, activeTab, shortSessionModal, saveConfirmModal, resetConfirmModal, countdownLogModal, clearCompletedModal]);

  const syncTimerToBackend = async (catId, start, accumulatedMs, running, taskId = null, immediateId = null) => {
    const res = await fetch('http://localhost:5000/api/timer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category_id: catId,
        task_id: taskId,
        immediate_id: immediateId,
        start_time: start ? new Date(start).toISOString() : null,
        accumulated_ms: Math.max(0, Math.round(accumulatedMs)),
        is_running: running ? 1 : 0
      })
    });
    if (!res.ok) throw new Error('Unable to save timer state');
  };

  const startTimer = async (catId, taskInfo = null) => {
    if (timerCategory) {
      alert('Save or reset the current timer before starting another one. This keeps time from being assigned to the wrong activity.');
      return;
    }
    const now = Date.now();
    if (taskInfo) {
      localStorage.setItem('focusflow_active_task', JSON.stringify(taskInfo));
    } else {
      localStorage.removeItem('focusflow_active_task');
    }
    startTimestampRef.current = now;
    activeTaskRef.current = taskInfo;
    setTimerCategory(catId);
    setIsTimerRunning(true);
    try {
      await syncTimerToBackend(catId, now, accumulatedMsRef.current, true, taskInfo?.id || null, taskInfo?.immediateId || null);
    } catch {
      localStorage.removeItem('focusflow_active_task');
      setTimerCategory(null);
      setIsTimerRunning(false);
      accumulatedMsRef.current = 0;
      startTimestampRef.current = null;
      activeTaskRef.current = null;
      alert('Unable to start the timer. Please check that the server is running.');
    }
  };

  const toggleTimer = async () => {
    if (isTimerRunning) {
      const elapsedSinceStart = startTimestampRef.current ? Math.max(0, Date.now() - startTimestampRef.current) : 0;
      accumulatedMsRef.current += elapsedSinceStart;
      setIsTimerRunning(false);
      await syncTimerToBackend(timerCategory, null, accumulatedMsRef.current, false, activeTaskRef.current?.id || null, activeTaskRef.current?.immediateId || null);
    } else {
      const now = Date.now();
      setIsTimerRunning(true);
      startTimestampRef.current = now;
      await syncTimerToBackend(timerCategory, now, accumulatedMsRef.current, true, activeTaskRef.current?.id || null, activeTaskRef.current?.immediateId || null);
    }
  };
  toggleTimerRef.current = toggleTimer;

  const resetTimerData = async () => {
    localStorage.removeItem('focusflow_active_task');
    setTimerCategory(null);
    setIsTimerRunning(false);
    accumulatedMsRef.current = 0;
    startTimestampRef.current = null;
    activeTaskRef.current = null;
    await syncTimerToBackend(null, null, 0, false);
  };

  const stopTimer = async () => {
    if (!timerCategory) return;

    let totalMs = accumulatedMsRef.current;
    if (isTimerRunning && startTimestampRef.current) {
      totalMs += Math.max(0, Date.now() - startTimestampRef.current);
    }
    const totalSeconds = Math.floor(totalMs / 1000);

    if (totalSeconds < 60) {
      setShortSessionModal({ seconds: totalSeconds });
      return;
    }

    const totalMinutes = Math.round(totalSeconds / 60);
    const activeCat = categories.find(c => c.id === timerCategory);

    let weight;

    if (activeTaskRef.current?.weight !== undefined && activeTaskRef.current?.weight !== null) {
      weight = Number(activeTaskRef.current.weight);
    } else {
      weight = activeCat?.default_weight !== undefined
        ? Number(activeCat.default_weight)
        : (activeCat?.is_productive === 1 ? 1.0 : 0.0);

  if (activeCat?.name === 'Other Productive') {
    const enteredWeight = window.prompt(
      `How productive was this ${totalMinutes}-minute session? Enter a weight from 0 to 1.`,
      String(activeCat.default_weight ?? 0.8)
    );

    if (enteredWeight === null) return;

    const parsedWeight = Number(enteredWeight.trim());
    if (!enteredWeight.trim() || !Number.isFinite(parsedWeight) || parsedWeight < 0 || parsedWeight > 1) {
      alert('Please enter a number from 0 to 1. Your timer is still running.');
      return;
    }

    weight = parsedWeight;
  }
}
    let notes = activeTaskRef.current?.title || 'Session timed via stopwatch';
    let taskId = activeTaskRef.current?.id || null;
    let immediateId = activeTaskRef.current?.immediateId || null;

    setSaveConfirmModal({
      categoryId: timerCategory,
      categoryName: activeCat?.name || 'Session',
      taskId: taskId,
      immediateId: immediateId,
      duration: totalMinutes,
      date: formatLocalDate(new Date()),
      notes: notes,
      weight: weight
    });
  };

  const resetTimer = () => {
    if (!timerCategory) return;
    const catName = categories.find(c => c.id === timerCategory)?.name || 'Stopwatch';
    setResetConfirmModal({
      type: 'stopwatch',
      title: 'Reset Active Stopwatch',
      message: `Reset your current ${catName} stopwatch session back to 00:00:00? Any unsaved time will be discarded.`
    });
  };

  // Keyboard Enter handler to confirm and save stopwatch session (Safely placed after fetchAllData & resetTimerData)
  const handleConfirmSaveSession = useCallback(async () => {
    if (!saveConfirmModal) return;
    try {
      const res = await fetch('http://localhost:5000/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category_id: saveConfirmModal.categoryId,
          task_id: saveConfirmModal.taskId,
          immediate_id: saveConfirmModal.immediateId || null,
          duration_minutes: saveConfirmModal.duration,
          date: saveConfirmModal.date,
          notes: saveConfirmModal.notes,
          weight: saveConfirmModal.weight
        })
      });
      if (!res.ok) throw new Error('Unable to save session');
      if (saveConfirmModal.immediateId) {
        const addedMins = Number(saveConfirmModal.duration) || 0;
        const immId = String(saveConfirmModal.immediateId);
        setCountdownTimers(prev =>
          prev.map(t => t.id === immId ? { ...t, totalMinutesSpent: (t.totalMinutesSpent || 0) + addedMins } : t)
        );
      }
      setSaveConfirmModal(null);
      await resetTimerData();
      fetchAllData();
      fetchCountdownTimers();
    } catch (err) {
      console.error('Error saving timer session:', err);
      alert('Unable to save session. Please check that the server is running.');
    }
  }, [saveConfirmModal, fetchAllData, fetchCountdownTimers]);

  // Listen for Enter & Escape keys on the Save Confirmation Modal
  useEffect(() => {
    if (!saveConfirmModal) return;

    const handleModalKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleConfirmSaveSession();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setSaveConfirmModal(null);
      }
    };

    window.addEventListener('keydown', handleModalKeyDown);
    return () => window.removeEventListener('keydown', handleModalKeyDown);
  }, [saveConfirmModal, handleConfirmSaveSession]);

  // SKIP/IGNORE DAY FUNCTION (for missed days)
  const skipDay = async (dateStr) => {
    try {
      const res = await fetch('http://localhost:5000/api/skipped-days', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          date: dateStr, 
          reason: 'Forgot to log' 
        })
      });

      if (res.ok) {
        setSkippedDays(prev => prev.some(day => day.date === dateStr)
          ? prev
          : [...prev, { date: dateStr, reason: 'Forgot to log' }]);
        setMissingDays(prev => prev.filter(d => d !== dateStr));
      } else {
        throw new Error('Unable to acknowledge the day');
      }
    } catch (err) {
      console.error("Error skipping day:", err);
      alert("Failed to skip day");
    }
  };

  // MUTATIONS (TASKS, MANUAL ENTRY, CUSTOM CATS)
  const handleTaskSubmit = async (e) => {
    e.preventDefault();
    if (!taskForm.title.trim()) {
      alert("Please enter a task title.");
      return;
    }
    if (!taskForm.category_id) {
      alert("Please select a category for this task.");
      return;
    }

    try {
      const res = await fetch('http://localhost:5000/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(taskForm)
      });

      if (!res.ok) {
        const err = await res.json();
        alert(err.error || "Failed to create task");
        return;
      }

      setTaskForm(prev => ({ ...prev, title: '' }));
      fetchAllData();
    } catch (err) {
      console.error("Error creating task:", err);
      alert("Backend connection error. Please make sure your server is running!");
    }
  };

  const startEditingTask = (task) => {
    setEditingTaskId(task.id);
    setEditingTaskTitle(task.title);
  };

  const saveTaskTitle = async (taskId) => {
    if (!editingTaskTitle.trim()) {
      alert("Task title cannot be empty.");
      return;
    }
    try {
      const res = await fetch(`http://localhost:5000/api/tasks/${taskId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: editingTaskTitle.trim() })
      });
      if (!res.ok) throw new Error('Failed to rename task');
      setEditingTaskId(null);
      setEditingTaskTitle('');
      fetchAllData();
    } catch (err) {
      console.error("Error updating task title:", err);
      alert("Unable to update task title.");
    }
  };

  const toggleTaskComplete = async (id, currentCompleted) => {
    try {
      const res = await fetch(`http://localhost:5000/api/tasks/${id}/toggle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_completed: !currentCompleted })
      });
      if (!res.ok) throw new Error('Failed to update task');
      fetchAllData();
    } catch (err) {
      console.error("Error toggling task:", err);
    }
  };

  const deleteTask = async (id) => {
    if (!window.confirm("Delete this task?")) return;
    try {
      const res = await fetch(`http://localhost:5000/api/tasks/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete task');
      fetchAllData();
    } catch (err) {
      console.error("Error deleting task:", err);
      alert("Unable to delete task.");
    }
  };

  // HELLO-PANGEA/DND DRAG AND DROP HANDLER
  const handleDragEnd = async (result) => {
    if (!result.destination) return;
    const fromIndex = result.source.index;
    const dropIndex = result.destination.index;
    if (fromIndex === dropIndex) return;

    const reordered = Array.from(tasks);
    const [movedItem] = reordered.splice(fromIndex, 1);
    reordered.splice(dropIndex, 0, movedItem);

    setTasks(reordered);

    const taskOrders = reordered.map((item, idx) => ({
      id: item.id,
      position: idx + 1
    }));

    try {
      const res = await fetch('http://localhost:5000/api/tasks/reorder', {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ taskOrders })
      });
      if (!res.ok) {
        console.error("Server reorder error");
      }
    } catch (err) {
      console.error("Error saving task order:", err);
    }
  };

  // IMMEDIATE ACTION DRAG AND DROP HANDLER (Computes synchronously before React 19 state batch)
  const handleCountdownDragEnd = async (result) => {
    if (!result.destination) return;
    const fromIndex = result.source.index;
    const dropIndex = result.destination.index;
    if (fromIndex === dropIndex) return;

    const reordered = Array.from(timersRef.current);
    const [movedItem] = reordered.splice(fromIndex, 1);
    reordered.splice(dropIndex, 0, movedItem);
    const reorderedList = reordered.map((timer, idx) => ({
      ...timer,
      order: idx
    }));

    setCountdownTimers(reorderedList);

    try {
      const timerOrders = reorderedList.map((item, idx) => ({ id: item.id, position: idx }));
      await fetch('http://localhost:5000/api/countdowns/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timerOrders })
      });
    } catch (err) {
      console.error("Error saving immediate action order:", err);
    }
  };

  const manualLogTask = async (task) => {
    const inputMinutes = window.prompt(`Enter minutes spent working on "${task.title}":`, "30");
    if (!inputMinutes) return;
    const mins = parseInt(inputMinutes, 10);
    if (isNaN(mins) || mins <= 0) return alert("Please enter a valid number of minutes.");

    try {
      const res = await fetch('http://localhost:5000/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category_id: task.category_id,
          task_id: task.id,
          duration_minutes: mins,
          date: formatLocalDate(new Date()),
          notes: task.title,
          weight: task.weight
        })
      });
      if (!res.ok) throw new Error('Unable to save entry');
      fetchAllData();
    } catch (err) {
      console.error('Error saving task time:', err);
      alert('Unable to save this entry. Please try again.');
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualForm.category_id || !manualForm.duration_minutes) return;

    try {
      const res = await fetch('http://localhost:5000/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(manualForm)
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || 'Unable to save entry');
      }
      setManualForm(prev => ({ ...prev, duration_minutes: '', notes: '' }));
      fetchAllData();
    } catch (err) {
      console.error('Error saving manual entry:', err);
      alert(err.message || 'Unable to save this entry. Please try again.');
    }
  };

  const handleCategorySubmit = async (e) => {
    e.preventDefault();
    if (!categoryForm.name) return;

    const res = await fetch('http://localhost:5000/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(categoryForm)
    });

    if (res.ok) {
      setCategoryForm({ name: '', is_productive: true, color_code: '#3b82f6', default_weight: '1.0' });
      fetchAllData();
    } else {
      const err = await res.json();
      alert(err.error);
    }
  };

  const toggleCategoryActive = async (id, currentActive) => {
    try {
      const res = await fetch(`http://localhost:5000/api/categories/${id}/toggle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !currentActive })
      });
      if (!res.ok) throw new Error('Failed to update category');
      fetchAllData();
    } catch (err) {
      console.error("Error toggling category:", err);
    }
  };

  const deleteLog = async (id) => {
    if (!window.confirm("Delete this time entry?")) return;
    try {
      const res = await fetch(`http://localhost:5000/api/logs/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete entry');
      fetchAllData();
      fetchCountdownTimers();
    } catch (err) {
      console.error("Error deleting log:", err);
      alert("Unable to delete entry.");
    }
  };

  // MEMOIZED DATA CALCULATIONS
  const activeCategories = useMemo(() => {
    const active = categories.filter(c => c.is_active == 1 || c.is_active === true);
    return active.length > 0 ? active : categories;
  }, [categories]);

  // Stop & Log Elapsed Countdown Time (Discards < 30s cleanly; subtracts whole minutes)
  const stopAndLogCountdown = useCallback(async (timer, currentRemSnapshot) => {
    const remaining = Number.isFinite(currentRemSnapshot) ? currentRemSnapshot : timer.remainingSeconds;
    const elapsedSeconds = remaining < 0
      ? timer.totalSeconds + Math.abs(remaining)
      : Math.max(0, timer.totalSeconds - remaining);

    // Smoothly discard if less than 30 seconds elapsed (zero backend errors)
    if (elapsedSeconds < 30) {
      const restored = {
        ...timer,
        remainingSeconds: timer.totalSeconds,
        endTime: null,
        isRunning: false,
        isRinging: false
      };
      setCountdownTimers(prev => prev.map(t => t.id === timer.id ? restored : t));
      setImmediateNotice('Less than 30s elapsed — discarded smoothly without logging.');
      setTimeout(() => setImmediateNotice(''), 3000);
      try {
        await fetch('http://localhost:5000/api/countdowns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: String(restored.id),
            title: restored.title,
            total_seconds: restored.totalSeconds,
            remaining_seconds: restored.totalSeconds,
            is_completed: restored.isCompleted ? 1 : 0,
            position: restored.order ?? 0,
            mode: restored.mode || 'countdown',
            category_id: restored.categoryId || null,
            weight: restored.weight ?? 1.0
          })
        });
      } catch {}
      return;
    }

    // Pause timer cleanly while confirmation popup is open
    setCountdownTimers(prev =>
      prev.map(t => t.id === timer.id ? {
        ...t,
        remainingSeconds: remaining,
        endTime: null,
        isRunning: false,
        isRinging: false
      } : t)
    );

    const loggedMinutes = Math.round(elapsedSeconds / 60);
    const oldTotalMinutes = Math.round(timer.totalSeconds / 60);
    const newTotalMinutes = Math.max(0, oldTotalMinutes - loggedMinutes);

    const fallbackCatId = activeCategories[0]?.id ? String(activeCategories[0].id) : '';
    const catIdStr = timer.categoryId ? String(timer.categoryId) : fallbackCatId;

    setCountdownLogModal({
      timerId: timer.id,
      title: timer.title,
      categoryId: catIdStr,
      weight: String(timer.weight ?? 1.0),
      loggedMinutes,
      oldTotalMinutes,
      newTotalMinutes,
      isFinishAll: newTotalMinutes <= 0
    });
  }, [activeCategories]);

  // Open Manual Log Minutes modal for a Countdown timer (subtracts logged minutes from total limit)
  const openManualLogCountdown = useCallback((timer, currentRemSnapshot) => {
    const oldTotalMinutes = Math.round((timer.totalSeconds || 0) / 60);
    if (oldTotalMinutes <= 0) return;

    const remaining = Number.isFinite(currentRemSnapshot) ? currentRemSnapshot : timer.remainingSeconds;
    if (timer.isRunning) {
      setCountdownTimers(prev =>
        prev.map(t => t.id === timer.id ? {
          ...t,
          remainingSeconds: remaining,
          endTime: null,
          isRunning: false,
          isRinging: false
        } : t)
      );
    }

    const fallbackCatId = activeCategories[0]?.id ? String(activeCategories[0].id) : '';
    const catIdStr = timer.categoryId ? String(timer.categoryId) : fallbackCatId;

    setCountdownLogModal({
      timerId: timer.id,
      title: timer.title,
      categoryId: catIdStr,
      weight: String(timer.weight ?? 1.0),
      loggedMinutes: '',
      oldTotalMinutes,
      newTotalMinutes: oldTotalMinutes,
      isFinishAll: false,
      isManual: true
    });
  }, [activeCategories]);

  // Confirm & Log Immediate Action Countdown Session (supports Stop & Log + Manual Log)
  const handleConfirmCountdownLog = useCallback(async () => {
    if (!countdownLogModal) return;
    const catIdNum = Number(countdownLogModal.categoryId);
    const weightNum = Number(countdownLogModal.weight);
    const loggedMins = Number(countdownLogModal.loggedMinutes);

    if (countdownLogModal.isManual && (!Number.isInteger(loggedMins) || loggedMins <= 0 || loggedMins > countdownLogModal.oldTotalMinutes)) {
      alert(`Please enter a whole number of minutes between 1 and ${countdownLogModal.oldTotalMinutes}.`);
      return;
    }
    if (!Number.isInteger(loggedMins) || loggedMins <= 0) {
      alert('Please enter a valid number of minutes.');
      return;
    }
    if (!Number.isInteger(catIdNum) || catIdNum <= 0) {
      alert('Please select a category.');
      return;
    }
    if (!Number.isFinite(weightNum) || weightNum < 0 || weightNum > 1) {
      alert('Please enter a weight from 0 to 1.');
      return;
    }

    const computedNewTotalMins = Math.max(0, countdownLogModal.oldTotalMinutes - loggedMins);

    try {
      const logRes = await fetch('http://localhost:5000/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category_id: catIdNum,
          task_id: null,
          immediate_id: countdownLogModal.timerId,
          duration_minutes: loggedMins,
          date: formatLocalDate(new Date()),
          notes: countdownLogModal.title,
          weight: weightNum
        })
      });
      if (!logRes.ok) throw new Error('Unable to save log');

      const targetTimer = countdownTimers.find(t => t.id === countdownLogModal.timerId);
      if (targetTimer) {
        const isDone = computedNewTotalMins <= 0;
        const newTotalSecs = isDone ? 0 : computedNewTotalMins * 60;
        const updatedTimer = {
          ...targetTimer,
          categoryId: catIdNum,
          weight: weightNum,
          totalSeconds: isDone ? targetTimer.totalSeconds : newTotalSecs,
          remainingSeconds: newTotalSecs,
          totalMinutesSpent: (targetTimer.totalMinutesSpent || 0) + loggedMins,
          isCompleted: isDone,
          isRunning: false,
          isRinging: false,
          ringStartTime: null,
          alarmDone: false,
          endTime: null
        };

        setCountdownTimers(prev => {
          const next = prev.map(t => t.id === targetTimer.id ? updatedTimer : t);
          return next.sort((a, b) => (a.isCompleted ? 1 : 0) - (b.isCompleted ? 1 : 0) || a.order - b.order);
        });

        await fetch('http://localhost:5000/api/countdowns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: String(updatedTimer.id),
            title: updatedTimer.title,
            total_seconds: updatedTimer.totalSeconds,
            remaining_seconds: updatedTimer.remainingSeconds,
            is_completed: updatedTimer.isCompleted ? 1 : 0,
            position: updatedTimer.order ?? 0,
            mode: updatedTimer.mode || 'countdown',
            category_id: catIdNum,
            weight: weightNum
          })
        }).catch(() => {});
      }

      setCountdownLogModal(null);
      fetchAllData();
    } catch (err) {
      console.error('Error logging immediate action time:', err);
      alert('Unable to log time. Please check that the server is running.');
    }
  }, [countdownLogModal, countdownTimers, fetchAllData]);

  // Manual Log for Immediate Action Stopwatch Items
  const manualLogImmediate = async (timer) => {
    const catId = timer.categoryId || activeCategories[0]?.id;
    if (!catId) return alert('Please create or select a category first.');
    const inputMinutes = window.prompt(`Enter minutes spent working on "${timer.title}":`, '30');
    if (!inputMinutes) return;
    const mins = parseInt(inputMinutes, 10);
    if (isNaN(mins) || mins <= 0) return alert('Please enter a valid number of minutes.');

    try {
      const res = await fetch('http://localhost:5000/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category_id: Number(catId),
          task_id: null,
          immediate_id: timer.id,
          duration_minutes: mins,
          date: formatLocalDate(new Date()),
          notes: timer.title,
          weight: Number(timer.weight ?? 1.0)
        })
      });
      if (!res.ok) throw new Error('Unable to save entry');
      setCountdownTimers(prev =>
        prev.map(t => t.id === timer.id ? { ...t, totalMinutesSpent: (t.totalMinutesSpent || 0) + mins } : t)
      );
      fetchAllData();
      fetchCountdownTimers();
    } catch (err) {
      console.error('Error saving immediate action time:', err);
      alert('Unable to save this entry. Please try again.');
    }
  };

  // Enter & Esc Keyboard Support for Immediate Action Log Modal + Ringing Alarm
  useEffect(() => {
    const handleKey = (e) => {
      if (countdownLogModal) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleConfirmCountdownLog();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setCountdownLogModal(null);
        }
        return;
      }

      // On Immediate Action tab, pressing Enter while an alarm is ringing opens Stop & Log modal
      if (activeTab === 'countdowns' && e.key === 'Enter' && !saveConfirmModal && !resetConfirmModal && !shortSessionModal) {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
        const ringingTimer = timersRef.current.find(t => t.isRinging);
        if (ringingTimer) {
          e.preventDefault();
          const liveRawRem = ringingTimer.isRunning && ringingTimer.endTime
            ? Math.ceil((ringingTimer.endTime - Date.now()) / 1000)
            : ringingTimer.remainingSeconds;
          stopAndLogCountdown(ringingTimer, liveRawRem);
        }
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [countdownLogModal, handleConfirmCountdownLog, activeTab, saveConfirmModal, resetConfirmModal, shortSessionModal, stopAndLogCountdown]);

  const pieData = useMemo(() => {
    const map = {};
    let totalAllMinutes = 0;

    logs.forEach(log => {
      const name = log.category_name;
      const mins = log.duration_minutes;
      const w = log.weight !== undefined && log.weight !== null ? Number(log.weight) : 1.0;

      if (!map[name]) {
        map[name] = {
          name,
          value: 0,
          weightedMins: 0,
          is_productive: log.is_productive
        };
      }
      map[name].value += mins;
      map[name].weightedMins += (mins * w);
      totalAllMinutes += mins;
    });

    return Object.keys(map).map(name => {
      const cat = categories.find(c => c.name === name);
      const entry = map[name];
      const isRest = entry.is_productive === 0;
      const avgWeight = entry.value > 0
        ? (entry.weightedMins / entry.value)
        : 1.0;

      return {
        name,
        value: entry.value,
        color: cat ? cat.color_code : '#cbd5e1',
        isRest,
        avgWeight: isRest ? null : avgWeight.toFixed(2),
        percentage: totalAllMinutes > 0 ? Math.round((entry.value / totalAllMinutes) * 100) : 0
      };
    }).sort((a, b) => b.value - a.value);
  }, [logs, categories]);

  // Copy Proportion Distribution Data (With current hour and minute)
  const handleCopyProportionData = useCallback(() => {
    if (!pieData || pieData.length === 0) return;

    const now = new Date();
    const timeNowStr = now.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit'
    });

    const totalMins = pieData.reduce((acc, curr) => acc + curr.value, 0);
    const periodStr = dateRange.startDate === dateRange.endDate
      ? dateRange.startDate
      : `${dateRange.startDate} to ${dateRange.endDate}`;

    const lines = [
      `Proportion Distribution ${dateRangeLabel}`,
      `Period: ${periodStr}`,
      `Time: ${timeNowStr}`,
      `Total Time: ${formatTotalTime(totalMins)} (${totalMins}m)`,
      '',
      ...pieData.map(entry => {
        const wt = entry.isRest ? 'Rest' : `${entry.avgWeight}x weight`;
        return `• ${entry.name}: ${formatTotalTime(entry.value)} (${entry.percentage}%) | ${wt}`;
      })
    ];

    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopiedProportion(true);
      setTimeout(() => setCopiedProportion(false), 2000);
    }).catch(() => {});
  }, [pieData, dateRange, dateRangeLabel]);

  // Copy all Immediate Action items (Remaining & Completed)
  const handleCopyImmediateActions = useCallback(() => {
    const allItems = timersRef.current || [];
    if (allItems.length === 0) return;

    const now = new Date();
    const dateStr = formatLocalDate(now);
    const timeStr = now.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit'
    });

    const remainingItems = allItems.filter(t => !t.isCompleted);
    const completedItems = allItems.filter(t => t.isCompleted);

    const formatItemLine = (t, prefix) => {
      const catName = categories.find(c => String(c.id) === String(t.categoryId))?.name || 'Uncategorized';
      const wt = `${Number(t.weight ?? 1.0).toFixed(1)}x`;
      const spent = `${formatTotalTime(t.totalMinutesSpent || 0)} spent`;

      if (t.mode === 'stopwatch') {
        return `${prefix} ${t.title} | ${catName} (${wt}) | Stopwatch | ${spent}`;
      }

      const limitMins = Math.round((t.totalSeconds || 0) / 60);
      if (t.isCompleted) {
        return `${prefix} ${t.title} | ${catName} (${wt}) | Countdown (Limit: ${limitMins}m) | ${spent}`;
      }

      const liveRem = t.isRunning && t.endTime
        ? Math.max(0, Math.ceil((t.endTime - now.getTime()) / 1000))
        : (t.remainingSeconds ?? 0);
      return `${prefix} ${t.title} | ${catName} (${wt}) | Countdown: ${formatTimer(liveRem)} left (Limit: ${limitMins}m) | ${spent}`;
    };

    const lines = [
      `Immediate Action Queue`,
      `Date: ${dateStr} • ${timeStr}`,
      `Remaining: ${remainingItems.length} | Completed: ${completedItems.length}`,
      '',
      '[Remaining]',
      ...(remainingItems.length > 0 ? remainingItems.map(t => formatItemLine(t, '•')) : ['(None)']),
      '',
      '[Completed]',
      ...(completedItems.length > 0 ? completedItems.map(t => formatItemLine(t, '✓')) : ['(None)'])
    ];

    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopiedImmediate(true);
      setTimeout(() => setCopiedImmediate(false), 2000);
    }).catch(() => {});
  }, [categories]);

  // Immediate Action summary totals (strictly logged/committed minutes — no live ticking)
  const immediateStats = useMemo(() => {
    let remainingMins = 0;
    let completedMins = 0;

    countdownTimers.forEach(t => {
      completedMins += Number(t.totalMinutesSpent || 0);
      if (!t.isCompleted && t.mode !== 'stopwatch') {
        remainingMins += Math.round((t.totalSeconds || 0) / 60);
      }
    });

    return { remainingMins, completedMins };
  }, [countdownTimers]);

  // Combined copy button for the top date-range bar
  // Includes Immediate Action queue ONLY when "Today" is selected
  const handleCopyRangeSummary = useCallback(() => {
    const now = new Date();
    const timeNowStr = now.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit'
    });
    const todayStr = formatLocalDate(now);
    const isTodayRange = dateRange.startDate === todayStr && dateRange.endDate === todayStr;

    const periodStr = dateRange.startDate === dateRange.endDate
      ? dateRange.startDate
      : `${dateRange.startDate} to ${dateRange.endDate}`;

    const totalMins = pieData.reduce((acc, curr) => acc + curr.value, 0);

    const lines = [
      `FocusFlow Summary ${dateRangeLabel}`,
      `Period: ${periodStr}`,
      `Time: ${timeNowStr}`,
      `Productivity Index: ${analytics.productivityRatio}%`,
      '',
      `Proportion Distribution ${dateRangeLabel}`,
      `Total Time: ${formatTotalTime(totalMins)} (${totalMins}m)`,
      ...(pieData.length > 0
        ? pieData.map(entry => {
            const wt = entry.isRest ? 'Rest' : `${entry.avgWeight}x weight`;
            return `• ${entry.name}: ${formatTotalTime(entry.value)} (${entry.percentage}%) | ${wt}`;
          })
        : ['(No logs recorded)'])
    ];

    if (isTodayRange) {
      const allItems = timersRef.current || [];
      const remainingItems = allItems.filter(t => !t.isCompleted);
      const completedItems = allItems.filter(t => t.isCompleted);

      const formatItemLine = (t, prefix) => {
        const catObj = categories.find(c => String(c.id) === String(t.categoryId));
        const catName = catObj?.name || t.categoryName || 'Uncategorized';
        const wt = `${Number(t.weight ?? 1.0).toFixed(1)}x`;
        const spent = `${formatTotalTime(t.totalMinutesSpent || 0)} spent`;

        if (t.mode === 'stopwatch') {
          return `${prefix} ${t.title} | ${catName} (${wt}) | Stopwatch | ${spent}`;
        }

        const limitMins = Math.round((t.totalSeconds || 0) / 60);
        if (t.isCompleted) {
          return `${prefix} ${t.title} | ${catName} (${wt}) | Countdown (Limit: ${limitMins}m) | ${spent}`;
        }

        const liveRem = t.isRunning && t.endTime
          ? Math.max(0, Math.ceil((t.endTime - now.getTime()) / 1000))
          : (t.remainingSeconds ?? 0);
        return `${prefix} ${t.title} | ${catName} (${wt}) | Countdown: ${formatTimer(liveRem)} left (Limit: ${limitMins}m) | ${spent}`;
      };

      lines.push(
        '',
        'Immediate Action Queue',
        `Work Remaining: ${immediateStats.remainingMins} min | Work Completed: ${immediateStats.completedMins} min`,
        `Remaining: ${remainingItems.length} | Completed: ${completedItems.length}`,
        '',
        '[Remaining]',
        ...(remainingItems.length > 0 ? remainingItems.map(t => formatItemLine(t, '•')) : ['(None)']),
        '',
        '[Completed]',
        ...(completedItems.length > 0 ? completedItems.map(t => formatItemLine(t, '✓')) : ['(None)'])
      );
    }

    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    }).catch(() => {});
  }, [pieData, dateRange, dateRangeLabel, analytics.productivityRatio, categories, immediateStats]);

  // Confirm handler to delete all completed items in Tasks or Immediate Action
  const handleConfirmClearCompleted = useCallback(async () => {
    if (!clearCompletedModal) return;

    if (clearCompletedModal.section === 'tasks') {
      try {
        const res = await fetch('http://localhost:5000/api/tasks/completed', { method: 'DELETE' });
        if (!res.ok) throw new Error('Failed to clear completed tasks');
        setClearCompletedModal(null);
        fetchAllData();
      } catch (err) {
        console.error('Error clearing completed tasks:', err);
        alert('Unable to clear completed tasks. Please make sure the backend server is running.');
      }
      return;
    }

    // Immediate Action section (updates screen + localStorage immediately, then syncs SQLite)
    const remainingActive = timersRef.current
      .filter(t => !t.isCompleted)
      .map((t, idx) => ({ ...t, order: idx }));

    setCountdownTimers(remainingActive);
    localStorage.setItem('focus_countdown_timers', JSON.stringify(remainingActive));
    setClearCompletedModal(null);

    try {
      await fetch('http://localhost:5000/api/countdowns/completed', { method: 'DELETE' });
      if (remainingActive.length > 0) {
        await fetch('http://localhost:5000/api/countdowns/reorder', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            timerOrders: remainingActive.map((item, idx) => ({ id: item.id, position: idx }))
          })
        });
      }
    } catch (err) {
      console.error('Error clearing completed immediate actions:', err);
    }
  }, [clearCompletedModal, fetchAllData]);

  // Enter & Esc support for Clear Completed confirmation modal
  useEffect(() => {
    if (!clearCompletedModal) return;
    const handleKey = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleConfirmClearCompleted();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setClearCompletedModal(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [clearCompletedModal, handleConfirmClearCompleted]);

  const barData = useMemo(() => {
    const dateMap = {};
    let cursor = dateRange.startDate;
    while (cursor <= dateRange.endDate) {
      dateMap[cursor] = { date: cursor, _productive: 0, _total: 0, prodPercent: 0 };
      cursor = addDaysToYMD(cursor, 1);
    }

    logs.forEach(log => {
      if (dateMap[log.date]) {
        dateMap[log.date][log.category_name] = (dateMap[log.date][log.category_name] || 0) + log.duration_minutes;
        dateMap[log.date]._total += log.duration_minutes;
        if (log.is_productive) {
          const weight = log.weight !== undefined && log.weight !== null ? Number(log.weight) : 1.0;
          dateMap[log.date]._productive += (log.duration_minutes * weight);
        }
      }
    });

    Object.values(dateMap).forEach(day => {
      day.prodPercent = day._total > 0 ? Math.round((day._productive / day._total) * 100) : 0;
    });

    return Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));
  }, [logs, dateRange]);

  const heatmapGrid = useMemo(() => {
    const grid = [];
    const today = new Date();
    const startYearDate = new Date();
    startYearDate.setDate(today.getDate() - 364);

    let tempDate = new Date(startYearDate);
    tempDate.setHours(12, 0, 0, 0);
    today.setHours(12, 0, 0, 0);

    while (tempDate <= today) {
      const formatted = formatLocalDate(tempDate);
      const dayData = (analytics.heatmapBreakdown && analytics.heatmapBreakdown[formatted]) || { productive: 0, total: 0 };
      const ratio = dayData.total > 0 ? (dayData.productive / dayData.total) : null;

      grid.push({
        date: formatted,
        ratio,
        total: dayData.total,
        productive: dayData.productive
      });
      tempDate.setDate(tempDate.getDate() + 1);
    }
    return grid;
  }, [analytics.heatmapBreakdown]);

  return (
    <div className="flex h-screen bg-gray-50 text-gray-800 font-sans antialiased col-start-2">

      {/* SIDEBAR NAVIGATION */}
      <aside className="w-64 bg-white border-r border-gray-100 flex flex-col shrink-0">
        <div className="p-6 border-b border-gray-100 flex items-center space-x-3">
          <Clock className="w-8 h-8 text-blue-600" />
          <span className="text-xl font-extrabold tracking-tight bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">
            FocusFlow
          </span>
        </div>
        <nav className="flex-1 p-4 space-y-1.5">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition-all ${activeTab === 'dashboard' ? 'bg-blue-50 text-blue-700 shadow-sm' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
              }`}
          >
            <Calendar className="w-5 h-5" />
            <span>Dashboard</span>
          </button>
          <button
            onClick={() => setActiveTab('tasks')}
            className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition-all ${activeTab === 'tasks' ? 'bg-blue-50 text-blue-700 shadow-sm' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
              }`}
          >
            <CheckSquare className="w-5 h-5 text-emerald-600" />
            <span>Tasks / To-Do</span>
          </button>

          {/* IMMEDIATE ACTION SIDEBAR ITEM */}
          <button
            onClick={() => setActiveTab('countdowns')}
            className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition-all ${activeTab === 'countdowns' ? 'bg-blue-50 text-blue-700 shadow-sm' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
              }`}
          >
            <Timer className="w-5 h-5 text-amber-500" />
            <span>Immediate Action</span>
          </button>

          <button
            onClick={() => setActiveTab('history')}
            className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition-all ${activeTab === 'history' ? 'bg-blue-50 text-blue-700 shadow-sm' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
              }`}
          >
            <CheckCircle className="w-5 h-5" />
            <span>Log History</span>
          </button>
          <button
            onClick={() => setActiveTab('categories')}
            className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition-all ${activeTab === 'categories' ? 'bg-blue-50 text-blue-700 shadow-sm' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
              }`}
          >
            <Plus className="w-5 h-5" />
            <span>Categories</span>
          </button>
        </nav>

        {/* SIDEBAR MINI RUNNING TIMER */}
        {timerCategory && (
          <div className="p-4 m-4 bg-gradient-to-br from-gray-900 to-slate-800 rounded-2xl text-white shadow-md">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center mb-2">
              <span className="text-xs uppercase font-semibold text-slate-400">
                Active Timer
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            </div>
            <div className="text-2xl font-mono font-bold tracking-wider mb-2">
              <TimerDisplay
                isRunning={isTimerRunning}
                startTimestamp={startTimestampRef.current}
                accumulatedMs={accumulatedMsRef.current}
              />
            </div>
            <div className="text-xs text-slate-300 break-words font-medium">
              Category: {categories.find(c => c.id === timerCategory)?.name}
            </div>
            {activeTaskRef.current && (
              <div className="text-[10px] text-emerald-400 break-words leading-tight font-semibold mt-1">
                Task: {activeTaskRef.current.title}
              </div>
            )}
            <div className="flex space-x-2 mt-4">
              <button
                onClick={toggleTimer}
                className="flex-1 bg-white/10 hover:bg-white/20 p-2 rounded-xl text-xs font-semibold flex items-center justify-center space-x-1 transition-all"
              >
                {isTimerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isTimerRunning ? 'Pause' : 'Resume'}</span>
              </button>
              <button
                onClick={stopTimer}
                className="flex-1 bg-emerald-500 hover:bg-emerald-600 p-2 rounded-xl text-xs font-semibold text-white flex items-center justify-center space-x-1 transition-all"
              >
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* MAIN VIEW AREA */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden">

        {/* MISSING DAY NOTIFICATION BANNER */}
        {missingDays.length > 0 && activeTab === 'dashboard' && (
          <div className="bg-amber-50 border-b border-amber-100 px-6 py-3 grid grid-cols-[minmax(0,1fr)_auto] items-center text-amber-800 shrink-0">
            <div className="flex items-center space-x-3 text-sm font-medium">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                You missed logging activities for: <strong className="font-semibold">{missingDays.join(', ')}</strong>. Keep your habit streak alive!
              </span>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => {
                  setManualForm(prev => ({ ...prev, date: missingDays[0] }));
                  setActiveTab('dashboard');
                  alert(`Manual logging date shifted to missing day: ${missingDays[0]}`);
                }}
                className="text-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold px-3 py-1.5 rounded-lg transition-all"
              >
                📝 Log Activity
              </button>
              <button
                onClick={() => {
                  if (window.confirm(`Skip ${missingDays[0]} (I forgot to log)?`)) {
                    skipDay(missingDays[0]);
                  }
                }}
                className="text-xs bg-gray-500 hover:bg-gray-600 text-white font-semibold px-3 py-1.5 rounded-lg transition-all"
              >
                ⏭️ Skip Day
              </button>
            </div>
          </div>
        )}

        {/* TOP STATUS BAR */}
        <header className="bg-white border-b border-gray-100 px-8 py-5 grid grid-cols-[minmax(0,1fr)_auto] items-center shrink-0">
          <div>
            <h2 className="text-xl font-bold text-gray-800 capitalize">
              {activeTab === 'dashboard' ? 'Dashboard Overview' : activeTab === 'tasks' ? 'Tasks & Action Items' : activeTab === 'countdowns' ? 'Immediate Action' : activeTab === 'history' ? 'Time Log History' : 'Manage Custom Categories'}
            </h2>
            <p className="text-xs text-gray-500">Track and refine your daily routines</p>
          </div>

          {/* DATE PICKER RANGE FILTER */}
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setDateRange({ startDate: getDaysAgoDate(0), endDate: getDaysAgoDate(0) })}
              className={`text-xs px-3 py-1.5 rounded-lg border font-semibold transition-all ${dateRange.startDate === getDaysAgoDate(0) && dateRange.endDate === getDaysAgoDate(0)
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}
            >
              Today
            </button>
            <button
              onClick={() => setDateRange({ startDate: getDaysAgoDate(6), endDate: getDaysAgoDate(0) })}
              className={`text-xs px-3 py-1.5 rounded-lg border font-semibold transition-all ${dateRange.startDate === getDaysAgoDate(6) && dateRange.endDate === getDaysAgoDate(0)
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}
            >
              7 Days
            </button>
            <button
              onClick={() => setDateRange({ startDate: getDaysAgoDate(29), endDate: getDaysAgoDate(0) })}
              className={`text-xs px-3 py-1.5 rounded-lg border font-semibold transition-all ${dateRange.startDate === getDaysAgoDate(29) && dateRange.endDate === getDaysAgoDate(0)
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}
            >
              30 Days
            </button>
            <input
              type="date"
              value={dateRange.startDate}
              onChange={(e) => setDateRange(prev => ({ ...prev, startDate: e.target.value }))}
              className="text-xs border rounded-lg p-1.5 bg-white font-medium text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <span className="text-xs text-gray-400">to</span>
            <input
              type="date"
              value={dateRange.endDate}
              onChange={(e) => setDateRange(prev => ({ ...prev, endDate: e.target.value }))}
              className="text-xs border rounded-lg p-1.5 bg-white font-medium text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <button
              type="button"
              onClick={handleCopyRangeSummary}
              className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 hover:text-gray-900 transition-all cursor-pointer"
              title={
                dateRange.startDate === getDaysAgoDate(0) && dateRange.endDate === getDaysAgoDate(0)
                  ? "Copy Today's summary (Productivity, Distribution & Immediate Actions)"
                  : "Copy range summary (Productivity & Distribution)"
              }
            >
              {copiedSummary ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4 text-gray-500" />
              )}
            </button>
          </div>
        </header>

        {/* CONTAINER FOR VIEWS */}
        <div className="flex-1 overflow-y-auto p-8 space-y-8">

          {/* TAB 1: DASHBOARD */}
          {activeTab === 'dashboard' && (
            <>
              {/* ANALYTICS METRICS */}
              <div className="grid grid-cols-4 gap-6">
                <div className="bg-white p-6 rounded-2xl border border-gray-100 flex items-center space-x-4 shadow-sm">
                  <div className="bg-blue-50 p-3 rounded-xl">
                    <TrendingUp className="w-6 h-6 text-blue-600" />
                  </div>
                  <div>
                    <span className="text-xs text-gray-400 font-semibold uppercase block">Productivity Index</span>
                    <span className="text-2xl font-bold text-gray-800">{analytics.productivityRatio}%</span>
                  </div>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-gray-100 flex items-center space-x-4 shadow-sm">
                  <div className="bg-emerald-50 p-3 rounded-xl">
                    <Award className="w-6 h-6 text-emerald-600" />
                  </div>
                  <div>
                    <span className="text-xs text-gray-400 font-semibold uppercase block">Consistency Rating</span>
                    <span className="text-2xl font-bold text-gray-800">
                      {analytics.consistencyScore !== null ? `${analytics.consistencyScore}/100` : 'N/A'}
                    </span>
                  </div>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-gray-100 flex items-center space-x-4 shadow-sm">
                  <div className="bg-purple-50 p-3 rounded-xl">
                    <Flame className="w-6 h-6 text-purple-600" />
                  </div>
                  <div>
                    <span className="text-xs text-gray-400 font-semibold uppercase block">Momentum Velocity</span>
                    <span className="text-2xl font-bold text-gray-800">
                      {analytics.momentumScore > 0 ? `+${analytics.momentumScore}%` : `${analytics.momentumScore}%`}
                    </span>
                  </div>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-gray-100 flex items-center space-x-4 shadow-sm">
                  <div className="bg-orange-50 p-3 rounded-xl">
                    <CheckCircle className="w-6 h-6 text-orange-600" />
                  </div>
                  <div>
                    <span className="text-xs text-gray-400 font-semibold uppercase block">Focus Blocks (25m)</span>
                    <span className="text-2xl font-bold text-gray-800">{analytics.focusBlocks} blocks</span>
                  </div>
                </div>
              </div>

{/* PRODUCTIVITY TARGET & REST CALCULATOR CARD (SOLUTION A: FOCUS TABS) */}
              {(() => {
                const todayStr = formatLocalDate(new Date());
                const todayLogs = weekLogs.filter(l => l.date === todayStr);
                const isWeekly = paceMode === 'weekly';
                const activePace = isWeekly
                  ? calculatePace(weekLogs, weeklyGoal, targetWeight, true)
                  : calculatePace(todayLogs, dailyGoal, targetWeight, false);

                return (
                  <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
                      
                      {/* MODE SWITCHER BUTTONS */}
                      <div className="flex items-center space-x-2 bg-gray-100 p-1 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setPaceMode('today')}
                          className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                            !isWeekly
                              ? 'bg-white text-blue-600 shadow-sm'
                              : 'text-gray-500 hover:text-gray-900'
                          }`}
                        >
                          <Target className="w-3.5 h-3.5" />
                          <span>Today's Target</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaceMode('weekly')}
                          className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                            isWeekly
                              ? 'bg-white text-indigo-600 shadow-sm'
                              : 'text-gray-500 hover:text-gray-900'
                          }`}
                        >
                          <TrendingUp className="w-3.5 h-3.5" />
                          <span>Weekly Target (7-Day Pace)</span>
                        </button>
                      </div>

                      {/* WORK WEIGHT SIMULATOR SLIDER */}
                      <div className="flex items-center space-x-2.5 bg-gray-50 px-3 py-1.5 rounded-xl border border-gray-100">
                        <span className="text-xs font-semibold text-gray-500">Simulate Weight:</span>
                        <input
                          type="range"
                          min="0.1"
                          max="1.0"
                          step="0.1"
                          value={targetWeight}
                          onChange={(e) => setTargetWeight(e.target.value)}
                          className="w-20 h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 bg-gray-200"
                        />
                        <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">
                          {targetWeight}x
                        </span>
                      </div>
                    </div>

                    {/* FOCUSED SINGLE VIEW */}
                    <div className="p-4 rounded-xl border border-gray-100 bg-gray-50/50 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-bold text-gray-800 uppercase tracking-wide">
                            {isWeekly ? 'Weekly 7-Day Target' : "Today's Target"}
                          </span>
                          <span className="text-[11px] text-gray-400 block">
                            {isWeekly
                              ? 'Calculates exact work you need to log TODAY to pull your 7-day average to your goal'
                              : 'Calculates your target pace and guilt-free rest buffer for today'}
                          </span>
                        </div>

                        <div className="flex items-center space-x-1.5">
                          <span className="text-xs text-gray-400 font-semibold">Goal:</span>
                          <input
                            type="number"
                            min="1"
                            max="100"
                            placeholder="60"
                            value={isWeekly ? weeklyGoal : dailyGoal}
                            onChange={(e) => isWeekly ? setWeeklyGoal(e.target.value) : setDailyGoal(e.target.value)}
                            className="w-14 text-center text-sm font-bold border border-gray-200 rounded-lg py-1 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                          />
                          <span className="text-xs font-bold text-gray-500">%</span>
                        </div>
                      </div>

                      <div className="flex items-baseline justify-between pt-1 border-t border-gray-200/50">
                        <span className="text-xs text-gray-500">
                          {isWeekly ? 'Current 7-Day Average:' : 'Current Today:'}
                        </span>
                        <div className="flex items-baseline space-x-2">
                          <span className="text-xs text-gray-400">
                            ({formatTotalTime(activePace.totalMinutes)} logged)
                          </span>
                          <span className="text-2xl font-extrabold text-gray-800 font-mono">
                            {activePace.currentPercent}%
                          </span>
                        </div>
                      </div>

                      {/* CLEAR, UNAMBIGUOUS STATUS BANNER */}
                      <div className={`p-3 rounded-xl text-xs font-semibold transition-all ${
                        activePace.status === 'surplus' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' :
                        activePace.status === 'deficit' ? (isWeekly ? 'bg-indigo-50 text-indigo-800 border border-indigo-200' : 'bg-blue-50 text-blue-800 border border-blue-200') :
                        activePace.status === 'impossible' ? 'bg-amber-50 text-amber-800 border border-amber-200' :
                        'bg-gray-100 text-gray-600 border border-gray-200'
                      }`}>
                        {activePace.message}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* CORE DASHBOARD PANEL */}
              <div className="grid grid-cols-12 gap-6">

                {/* TIMER & MANUAL LOG INTERFACE */}
                <div className="col-span-4 space-y-6">

                  {/* LIVE TIMER CARD */}
                  <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm relative">
                    <h3 className="text-base font-bold text-gray-800 mb-1">Live StopWatch</h3>
                    <p className="text-xs text-gray-400 mb-4">Click below or tap spacebar to control active tracking</p>

                    {!timerCategory ? (
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-gray-500 block">Select Category to Start Tracking</label>
                        <div className="grid grid-cols-2 gap-2">
                          {activeCategories.map(cat => (
                            <button
                              key={cat.id}
                              onClick={() => startTimer(cat.id)}
                              className="p-3 text-left border rounded-xl hover:bg-gray-50 text-sm font-semibold flex items-center space-x-2 transition-all"
                            >
                              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color_code }} />
                              <span className="text-gray-700 truncate">{cat.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center py-4">
                        <span className="text-xs bg-gray-100 px-3 py-1 rounded-full text-gray-600 font-semibold mb-3">
                          {categories.find(c => c.id === timerCategory)?.name} Session
                        </span>

                        <div className="text-4xl font-mono font-bold text-gray-800 tracking-wider mb-5">
                          <TimerDisplay
                            isRunning={isTimerRunning}
                            startTimestamp={startTimestampRef.current}
                            accumulatedMs={accumulatedMsRef.current}
                          />
                        </div>

                        <div className="flex items-center space-x-3 w-full">
                          <button
                            onClick={toggleTimer}
                            className={`flex-1 flex items-center justify-center space-x-2 py-2.5 rounded-xl text-sm font-semibold transition-all ${isTimerRunning ? 'bg-amber-500 text-white hover:bg-amber-600' : 'bg-emerald-500 text-white hover:bg-emerald-600'
                              }`}
                          >
                            {isTimerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                            <span>{isTimerRunning ? 'Pause' : 'Resume'}</span>
                          </button>
                          <button
                            onClick={stopTimer}
                            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center space-x-2 transition-all"
                          >
                            <CheckCircle className="w-4 h-4" />
                            <span>Stop & Save</span>
                          </button>
                          <button
                            onClick={resetTimer}
                            className="bg-gray-100 hover:bg-gray-200 text-gray-500 p-2.5 rounded-xl transition-all"
                            title="Reset Stopwatch"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* MANUAL ENTRY CARD */}
                  <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm">
                    <h3 className="text-base font-bold text-gray-800 mb-1">Log Minutes</h3>
                    <p className="text-xs text-gray-400 mb-4">Manually register minutes for any category</p>

                    <form onSubmit={handleManualSubmit} className="space-y-3">
                      <div>
                        <label className="text-xs font-semibold text-gray-500 block mb-1">Category</label>
                        <select
                          value={manualForm.category_id}
                          onChange={(e) => {
                            const selectedId = e.target.value;
                            const selectedCat = categories.find(c => c.id.toString() === selectedId);
                            const defWeight = selectedCat?.default_weight !== undefined 
                              ? selectedCat.default_weight.toString() 
                              : (selectedCat?.is_productive === 0 ? '0.0' : '1.0');
                            setManualForm(prev => ({
                              ...prev,
                              category_id: selectedId,
                              weight: defWeight
                            }));
                          }}
                          className="w-full text-sm border rounded-xl p-2 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                          required
                        >
                          <option value="">Select Category</option>
                          {activeCategories.map(cat => (
                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-semibold text-gray-500 block mb-1">Duration (Minutes)</label>
                          <input
                            type="number"
                            placeholder="e.g. 45"
                            value={manualForm.duration_minutes}
                            onChange={(e) => setManualForm(prev => ({ ...prev, duration_minutes: e.target.value }))}
                            className="w-full text-sm border rounded-xl p-2 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                            required
                            min="1"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-gray-500 block mb-1">Date</label>
                          <input
                            type="date"
                            value={manualForm.date}
                            onChange={(e) => setManualForm(prev => ({ ...prev, date: e.target.value }))}
                            className="w-full text-sm border rounded-xl p-2 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                            required
                          />
                        </div>
                      </div>

                      {/* PRODUCTIVITY WEIGHT FIELD (Un-locked and fully adjustable!) */}
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-xs font-semibold text-gray-500 block">Productivity Weight</label>
                          <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg">
                            {manualForm.weight}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.0"
                          max="1.0"
                          step="0.1"
                          value={manualForm.weight}
                          onChange={(e) => setManualForm(prev => ({ ...prev, weight: e.target.value }))}
                          className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 bg-gray-200"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-gray-500 block mb-1">Notes (Optional)</label>
                        <input
                          type="text"
                          placeholder="What did you focus on?"
                          value={manualForm.notes}
                          onChange={(e) => setManualForm(prev => ({ ...prev, notes: e.target.value }))}
                          className="w-full text-sm border rounded-xl p-2 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>

                      <button
                        type="submit"
                        className="w-full bg-gray-900 hover:bg-black text-white py-2.5 rounded-xl text-sm font-semibold transition-all mt-2"
                      >
                        Register Activity
                      </button>
                    </form>
                  </div>
                </div>

                {/* VISUAL CHARTS (SAFE FIXED HEIGHT CONTAINER TO PREVENT RESIZEOBSERVER MEMORY LEAK) */}
                <div className="col-span-8 grid grid-cols-2 gap-6">

{/* PIE CHART / DETAILED PROPORTION BREAKDOWN (RESIZABLE) */}
                  <div
                    style={{ height: `${propCardHeight}px` }}
                    className="bg-white p-6 pb-2 rounded-2xl border border-gray-100 shadow-sm flex flex-col transition-all relative"
                  >
                    <div className="flex items-center justify-between mb-2 pb-1 border-b border-gray-50 shrink-0">
                      <div>
                        <h3 className="text-base font-bold text-gray-800">
                          Proportion Distribution{' '}
                          <span className="text-xs font-bold text-blue-600 font-sans">
                            {dateRangeLabel}
                          </span>
                        </h3>
                        <p className="text-xs text-gray-400">
                          {showPieDetails ? 'Category breakdown & average weights' : 'Total split of logged hours across the range'}
                        </p>
                      </div>
                      {pieData.length > 0 && (
                        <div className="flex items-center space-x-1.5">
                          <button
                            type="button"
                            onClick={handleCopyProportionData}
                            className="p-1.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-600 hover:text-gray-900 transition-all cursor-pointer"
                            title="Copy proportion data to clipboard"
                          >
                            {copiedProportion ? (
                              <Check className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Copy className="w-4 h-4 text-gray-500" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowPieDetails(prev => !prev)}
                            className={`text-xs px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer border ${
                              showPieDetails
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border-gray-200'
                            }`}
                            title="Toggle between chart and detailed breakdown"
                          >
                            {showPieDetails ? '📊 Show Chart' : '📋 Show Details'}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-h-0 w-full relative">
                      {pieData.length > 0 ? (
                        showPieDetails ? (
                          /* DETAILED SECTION BREAKDOWN LIST (FLEX-EXPANDABLE) */
                          <div className="h-full flex flex-col">
                            {/* Top Column Header */}
                            <div className="flex items-center justify-between text-[10px] font-bold text-gray-400 uppercase tracking-wider px-3 pb-1.5 shrink-0">
                              <span>Category</span>
                              <div className="flex items-center space-x-4">
                                <span>Time</span>
                                <span className="w-14 text-center">Avg Weight</span>
                              </div>
                            </div>

                            <div className="flex-1 overflow-y-auto pr-1 space-y-2">
                              {pieData.map((entry, idx) => (
                                <div
                                  key={idx}
                                  className="p-3 rounded-xl border border-gray-100 bg-gray-50/50 hover:bg-gray-50 transition-all space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center space-x-2 min-w-0">
                                      <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs"
                                        style={{ backgroundColor: entry.color }}
                                      />
                                      <span className="text-xs font-bold text-gray-800 whitespace-nowrap">
                                        {entry.name}
                                      </span>
                                      <span className="text-[10px] font-bold text-gray-500 bg-white px-1.5 py-0.5 rounded border border-gray-200 shrink-0">
                                        {entry.percentage}%
                                      </span>
                                    </div>

                                    <div className="flex items-center space-x-4 shrink-0">
                                      <span
                                        className="text-xs font-bold text-gray-800 font-mono"
                                        title={`${entry.value} total minutes`}
                                      >
                                        {formatTotalTime(entry.value)}
                                      </span>

                                      {entry.isRest ? (
                                        <span className="w-14 text-center text-[10px] font-semibold text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-md">
                                          —
                                        </span>
                                      ) : (
                                        <span
                                          className="w-14 text-center text-[10px] font-mono font-bold text-blue-600 bg-blue-50 border border-blue-100 px-1.5 py-0.5 rounded-md"
                                          title="Average productivity weight"
                                        >
                                          {entry.avgWeight}x
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Visual proportion bar */}
                                  <div className="w-full bg-gray-200/60 h-1.5 rounded-full overflow-hidden">
                                    <div
                                      className="h-full rounded-full transition-all duration-500"
                                      style={{ width: `${entry.percentage}%`, backgroundColor: entry.color }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          /* DONUT PIE CHART */
                          <ResponsiveContainer width="99%" height="100%">
                            <PieChart>
                              <Pie
                                data={pieData}
                                cx="50%"
                                cy="45%"
                                innerRadius={65}
                                outerRadius={95}
                                paddingAngle={4}
                                dataKey="value"
                              >
                                {pieData.map((entry, idx) => (
                                  <Cell key={`cell-${idx}`} fill={entry.color} />
                                ))}
                              </Pie>
                              <Tooltip formatter={(value) => `${value} min`} />
                              <Legend layout="horizontal" align="center" verticalAlign="bottom" />
                            </PieChart>
                          </ResponsiveContainer>
                        )
                      ) : (
                        <div className="h-full flex items-center justify-center text-sm text-gray-400">
                          No logged minutes registered in this range.
                        </div>
                      )}
                    </div>

                    {/* LIVE CURRENT DATE & TIME FOOTER (CLEAN) */}
                    <CurrentDateTime />

                    {/* RESIZE SLIDER DRAG HANDLE AT THE BOTTOM */}
                    <div
                      onMouseDown={handleResizeMouseDown}
                      className="w-full flex items-center justify-center py-2 cursor-row-resize hover:bg-gray-50 active:bg-gray-100 transition-colors select-none group mt-1 rounded-b-xl"
                      title="Click and drag up or down to adjust section height"
                    >
                      <div className="w-12 h-1 bg-gray-200 group-hover:bg-blue-400 group-active:bg-blue-600 rounded-full transition-colors" />
                    </div>
                  </div>

                  {/* STACKED BAR CHART */}
                  <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm flex flex-col h-[400px]">
                    <h3 className="text-base font-bold text-gray-800 mb-1">Daily Breakdown</h3>
                    <p className="text-xs text-gray-400 mb-2">Volume comparison across active days (hover for %)</p>

                    <div className="flex-1 w-full h-[300px] relative">
                      {logs.length > 0 ? (
                        <ResponsiveContainer width="99%" height={300}>
                          <BarChart data={barData} margin={{ top: 5, right: 25, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                            <XAxis
                              dataKey="date"
                              interval={0}
                              tickFormatter={(str) => {
                                if (barData.length > 10) {
                                  const isFirst = str === barData[0]?.date;
                                  const isLast = str === barData[barData.length - 1]?.date;
                                  return (isFirst || isLast) ? str.slice(5) : '';
                                }
                                return str.slice(5);
                              }}
                              tickLine={false}
                              axisLine={false}
                              style={{ fontSize: '11px', fill: '#64748b', fontWeight: 600 }}
                            />
                            <YAxis tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#94a3b8' }} />
                            <Tooltip content={<DailyBarTooltip />} />
                            {activeCategories.map(cat => (
                              <Bar
                                key={cat.id}
                                dataKey={cat.name}
                                stackId="a"
                                fill={cat.color_code}
                                radius={[2, 2, 0, 0]}
                              />
                            ))}
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center text-sm text-gray-400">
                          No data found. Register logs above to start charting.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

              </div>

              {/* GITHUB STYLE CONTRIBUTION HEATMAP GRID (365 DAYS) */}
              <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm flex flex-col">
                <h3 className="text-base font-bold text-gray-800 mb-1">Habit Consistency Grid</h3>
                <p className="text-xs text-gray-400 mb-6">Total consistency logs tracked across the previous 365 days</p>

                <div className="overflow-x-auto">
                  <div className="grid grid-rows-7 grid-flow-col gap-1 select-none min-w-[700px] w-fit">
                    {heatmapGrid.map((day, idx) => {
                      let style = {};
                      let tooltipText = `${day.date}: No logged time (Day off)`;

                      if (day.ratio !== null) {
                        const hue = day.ratio * 120;
                        const lightness = 50 - (day.ratio * 15);
                        style = { backgroundColor: `hsl(${hue}, 85%, ${lightness}%)` };
                        tooltipText = `${day.date}: ${day.productive}m productive / ${day.total}m total (${Math.round(day.ratio * 100)}% focused)`;
                      }

                      return (
                        <div
                          key={idx}
                          style={style}
                          className={`w-2.5 h-2.5 rounded-[2px] transition-all hover:ring-1 hover:ring-gray-400 ${day.ratio === null ? 'bg-gray-100' : ''
                            }`}
                          title={tooltipText}
                        />
                      );
                    })}
                  </div>
                  <div className="flex items-center space-x-2 justify-end text-xs text-gray-400 mt-4">
                    <span>Day Off</span>
                    <div className="w-2.5 h-2.5 rounded-[2px] bg-gray-100" />
                    <span>0% Focus (Rest Only)</span>
                    <div className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: 'hsl(0, 85%, 50%)' }} />
                    <div className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: 'hsl(60, 85%, 42.5%)' }} />
                    <div className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: 'hsl(120, 85%, 35%)' }} />
                    <span>100% Focus (Productive Only)</span>
                  </div>
                </div>
              </div>

              {/* SKIPPED DAYS SECTION */}
              {skippedDays.length > 0 && (
                <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm">
                  <h3 className="text-base font-bold text-gray-800 mb-1">Acknowledged Days Off</h3>
                  <p className="text-xs text-gray-400 mb-4">These days were skipped but won't break your habit streak</p>

                  <div className="flex flex-wrap gap-2">
                    {skippedDays.map((skipEntry, idx) => (
                      <div
                        key={idx}
                        className="flex items-center space-x-2 bg-gray-100 px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 group hover:bg-gray-200 transition-all"
                      >
                        <span>{skipEntry.date}</span>
                        <button
                          onClick={async () => {
                            try {
                              const res = await fetch(`http://localhost:5000/api/skipped-days/${skipEntry.date}`, { method: 'DELETE' });
                              if (!res.ok) throw new Error('Unable to un-skip day');
                              setSkippedDays(prev => prev.filter(d => d.date !== skipEntry.date));
                              fetchAllData();
                            } catch (err) {
                              console.error("Error un-skipping day:", err);
                            }
                          }}
                          className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-600 transition-all"
                          title="Un-skip this day (if you remember the log)"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 2: TASKS & TO-DO LIST */}
          {activeTab === 'tasks' && (
            <div className="grid grid-cols-12 gap-6">

              {/* CREATE TASK CARD */}
              <div className="col-span-4 bg-white p-6 rounded-2xl border border-gray-100 shadow-sm h-fit">
                <h3 className="text-base font-bold text-gray-800 mb-1">Add New Action Item</h3>
                <p className="text-xs text-gray-400 mb-4">Plan upcoming tasks and pre-assign their focus category</p>

                <form onSubmit={handleTaskSubmit} className="space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Task Title</label>
                    <input
                      type="text"
                      placeholder="e.g. Solve 5 LeetCode C++ problems"
                      value={taskForm.title}
                      onChange={(e) => setTaskForm(prev => ({ ...prev, title: e.target.value }))}
                      className="w-full text-sm border rounded-xl p-2 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Target Category</label>
                    <select
                      value={taskForm.category_id}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        const selectedCat = categories.find(c => c.id.toString() === selectedId);
                        const defWeight = selectedCat?.default_weight !== undefined 
                          ? selectedCat.default_weight.toString() 
                          : (selectedCat?.is_productive === 0 ? '0.0' : '1.0');
                        setTaskForm(prev => ({
                          ...prev,
                          category_id: selectedId,
                          weight: defWeight
                        }));
                      }}
                      className="w-full text-sm border rounded-xl p-2 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                      required
                    >
                      <option value="">Select Category</option>
                      {activeCategories.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* PRE-SET TASK WEIGHT (Un-locked and fully adjustable!) */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-xs font-semibold text-gray-500 block">Pre-Set Task Weight</label>
                      <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg">
                        {taskForm.weight}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.0"
                      max="1.0"
                      step="0.1"
                      value={taskForm.weight}
                      onChange={(e) => setTaskForm(prev => ({ ...prev, weight: e.target.value }))}
                      className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 bg-gray-200"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl text-sm font-semibold transition-all mt-2 flex items-center justify-center space-x-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create Action Item</span>
                  </button>
                </form>
              </div>

              {/* LIST OF TASKS (SMOOTH @HELLO-PANGEA/DND DRAG & DROP) */}
              <div className="col-span-8 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
                <div className="p-6 border-b border-gray-100 flex justify-between items-center">
                  <div>
                    <h3 className="text-base font-bold text-gray-800">Your Action Items</h3>
                    <p className="text-xs text-gray-400">Drag handle (⋮⋮) to reorder • Click edit (✏️) to rename task</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    {tasks.some(t => t.is_completed === 1) && (
                      <button
                        type="button"
                        onClick={() => setClearCompletedModal({
                          section: 'tasks',
                          count: tasks.filter(t => t.is_completed === 1).length
                        })}
                        className="text-xs font-bold bg-red-50 hover:bg-red-100 text-red-600 px-3 py-1 rounded-full border border-red-200 flex items-center space-x-1 transition-all cursor-pointer"
                        title="Delete all completed tasks"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear Completed ({tasks.filter(t => t.is_completed === 1).length})</span>
                      </button>
                    )}
                    <span className="text-xs font-bold bg-gray-100 text-gray-600 px-3 py-1 rounded-full">
                      {tasks.filter(t => t.is_completed === 0).length} Pending
                    </span>
                  </div>
                </div>

                {tasks.length > 0 ? (
                  <DragDropContext onDragEnd={handleDragEnd}>
                    <Droppable droppableId="tasks-list">
                      {(provided) => (
                        <div
                          {...provided.droppableProps}
                          ref={provided.innerRef}
                          className="divide-y divide-gray-100 flex-1"
                        >
                          {tasks.map((task, index) => {
                            const isTaskTimerActive = activeTaskRef.current?.id === task.id;
                            const isEditingThisTask = editingTaskId === task.id;

                            return (
                              <Draggable
                                key={task.id.toString()}
                                draggableId={task.id.toString()}
                                index={index}
                              >
                                {(provided, snapshot) => (
                                  <div
                                    ref={provided.innerRef}
                                    {...provided.draggableProps}
                                    className={`p-5 grid grid-cols-[minmax(0,1fr)_auto] items-center transition-colors ${snapshot.isDragging
                                        ? 'bg-blue-50 shadow-md ring-1 ring-blue-300 rounded-xl'
                                        : 'hover:bg-gray-50/50'
                                      } ${task.is_completed === 1 ? 'opacity-50 bg-gray-50/30' : ''}`}
                                  >
                                    <div className="flex items-start space-x-3 flex-1 min-w-0 pr-4">
                                      {/* DRAG HANDLE */}
                                      <div className="flex items-center space-x-1 shrink-0 mt-0.5">
                                        <div
                                          {...provided.dragHandleProps}
                                          className="cursor-grab active:cursor-grabbing p-1 rounded hover:bg-gray-100 transition-all shrink-0"
                                          title="Click and drag to reorder"
                                        >
                                          <GripVertical className="w-4 h-4 text-gray-400 hover:text-gray-700 pointer-events-none" />
                                        </div>
                                      </div>

                                      {/* CHECKBOX */}
                                      <input
                                        type="checkbox"
                                        checked={task.is_completed === 1}
                                        onChange={() => toggleTaskComplete(task.id, task.is_completed === 1)}
                                        className="w-5 h-5 accent-emerald-600 rounded cursor-pointer shrink-0 mt-0.5"
                                      />

                                      {/* TASK TITLE & DETAILS / INLINE EDIT INPUT */}
                                      <div className="flex-1 min-w-0">
                                        {isEditingThisTask ? (
                                          <div className="flex items-center space-x-2 my-1">
                                            <input
                                              type="text"
                                              value={editingTaskTitle}
                                              onChange={(e) => setEditingTaskTitle(e.target.value)}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') saveTaskTitle(task.id);
                                                if (e.key === 'Escape') setEditingTaskId(null);
                                              }}
                                              className="text-sm border border-blue-400 rounded-lg px-2 py-1 font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-blue-500 w-full"
                                              autoFocus
                                            />
                                            <button
                                              onClick={() => saveTaskTitle(task.id)}
                                              className="p-1.5 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-lg transition-all"
                                              title="Save title"
                                            >
                                              <Check className="w-4 h-4" />
                                            </button>
                                            <button
                                              onClick={() => setEditingTaskId(null)}
                                              className="p-1.5 bg-gray-100 text-gray-500 hover:bg-gray-200 rounded-lg transition-all"
                                              title="Cancel"
                                            >
                                              <X className="w-4 h-4" />
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="flex items-start space-x-2 group min-w-0">
                                            <span
                                              className={`text-sm font-semibold break-words leading-snug flex-1 ${
                                                task.is_completed === 1
                                                  ? 'line-through text-gray-400'
                                                  : 'text-gray-800'
                                              }`}
                                            >
                                              {task.title}
                                            </span>

                                            {task.is_completed === 0 && (
                                              <button
                                                onClick={() => startEditingTask(task)}
                                                className="opacity-0 group-hover:opacity-100 p-1 text-gray-400 hover:text-blue-600 transition-all rounded shrink-0 mt-0.5"
                                                title="Edit task name"
                                              >
                                                <Edit2 className="w-3.5 h-3.5" />
                                              </button>
                                            )}
                                          </div>
                                        )}

                                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                          <span
                                            className="w-2 h-2 rounded-full shrink-0"
                                            style={{ backgroundColor: task.color_code }}
                                          />
                                          <span className="text-xs text-gray-400 font-medium truncate">{task.category_name}</span>
                                          <span className="text-[10px] font-mono font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">
                                            {task.weight}x
                                          </span>

                                          {/* CUMULATIVE TIME SPENT BADGE */}
                                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center space-x-1 shrink-0">
                                            <Clock className="w-3 h-3" />
                                            <span>{formatTotalTime(task.total_minutes_spent)} spent</span>
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* IN-LINE TASK TIMER CONTROLS */}
                                    <div className="flex items-center space-x-2 shrink-0">
                                      {isTaskTimerActive ? (
                                        /* ACTIVE IN-LINE STOPWATCH */
                                        <div className="flex items-center space-x-2 bg-slate-900 text-white px-3 py-1.5 rounded-xl shadow-sm">
                                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                          <TimerDisplay
                                            isRunning={isTimerRunning}
                                            startTimestamp={startTimestampRef.current}
                                            accumulatedMs={accumulatedMsRef.current}
                                            className="font-mono text-xs font-bold tracking-wider"
                                          />
                                          <button
                                            onClick={toggleTimer}
                                            className="p-1 hover:bg-white/20 rounded transition-all ml-1"
                                            title={isTimerRunning ? 'Pause' : 'Resume'}
                                          >
                                            {isTimerRunning ? <Pause className="w-3.5 h-3.5 text-amber-400" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
                                          </button>
                                          <button
                                            onClick={stopTimer}
                                            className="bg-emerald-500 hover:bg-emerald-600 text-white px-2 py-1 rounded text-xs font-semibold transition-all ml-1"
                                            title="Save session"
                                          >
                                            Save
                                          </button>
                                        </div>
                                      ) : (
                                        /* INACTIVE TASK CONTROLS */
                                        task.is_completed === 0 && (
                                          <>
                                            <button
                                              onClick={() => startTimer(task.category_id, { id: task.id, title: task.title, weight: task.weight })}
                                              className="bg-emerald-500 hover:bg-emerald-600 text-white px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition-all shadow-sm"
                                              title="Start Stopwatch on this task label"
                                            >
                                              <Play className="w-3.5 h-3.5" />
                                              <span>Start Timer</span>
                                            </button>
                                            <button
                                              onClick={() => manualLogTask(task)}
                                              className="bg-gray-100 hover:bg-gray-200 text-gray-600 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all"
                                              title="Manually type elapsed time"
                                            >
                                              Log Minutes
                                            </button>
                                          </>
                                        )
                                      )}

                                      <button
                                        onClick={() => deleteTask(task.id)}
                                        className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-600 transition-all ml-1"
                                        title="Delete task"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </Draggable>
                            );
                          })}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </DragDropContext>
                ) : (
                  <div className="p-12 text-center text-sm text-gray-400">
                    No action items created yet. Add your first task on the left!
                  </div>
                )}
              </div>

            </div>
          )}

          {/* TAB 3: IMMEDIATE ACTION */}
          {activeTab === 'countdowns' && (
            <div className="grid grid-cols-12 gap-6">

              {/* CREATE IMMEDIATE ACTION CARD */}
              <div className="col-span-4 bg-white p-6 rounded-2xl border border-gray-100 shadow-sm h-fit">
                <div className="flex items-center space-x-2.5 mb-1">
                  <Timer className="w-5 h-5 text-amber-500" />
                  <h3 className="text-base font-bold text-gray-800">Add Immediate Action</h3>
                </div>
                <p className="text-xs text-gray-400 mb-4">Short-term tasks with deadlines, categories & direct logging</p>

                <form onSubmit={handleAddCountdownTimer} className="space-y-4">
                  {/* MODE SWITCHER */}
                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1.5">Tracking Mode</label>
                    <div className="grid grid-cols-2 gap-2 bg-gray-100 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setNewCountdownMode('countdown')}
                        className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                          newCountdownMode === 'countdown'
                            ? 'bg-white text-amber-600 shadow-xs'
                            : 'text-gray-500 hover:text-gray-800'
                        }`}
                      >
                        <Timer className="w-3.5 h-3.5" />
                        <span>Countdown</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewCountdownMode('stopwatch')}
                        className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                          newCountdownMode === 'stopwatch'
                            ? 'bg-white text-emerald-600 shadow-xs'
                            : 'text-gray-500 hover:text-gray-800'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Stopwatch</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Task / Action Label</label>
                    <input
                      type="text"
                      placeholder="e.g. Finish Calculus Sheet"
                      value={newCountdownTitle}
                      onChange={(e) => setNewCountdownTitle(e.target.value)}
                      className="w-full text-sm border rounded-xl p-2.5 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Category</label>
                    <select
                      value={newCountdownCategoryId}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        const selectedCat = categories.find(c => c.id.toString() === selectedId);
                        const defWeight = selectedCat?.default_weight !== undefined
                          ? selectedCat.default_weight.toString()
                          : (selectedCat?.is_productive === 0 ? '0.0' : '1.0');
                        setNewCountdownCategoryId(selectedId);
                        setNewCountdownWeight(defWeight);
                      }}
                      className="w-full text-sm border rounded-xl p-2.5 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                      required
                    >
                      <option value="">Select Category</option>
                      {activeCategories.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* PRODUCTIVITY WEIGHT SLIDER */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-xs font-semibold text-gray-500 block">Task Weight</label>
                      <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg">
                        {newCountdownWeight}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.0"
                      max="1.0"
                      step="0.1"
                      value={newCountdownWeight}
                      onChange={(e) => setNewCountdownWeight(e.target.value)}
                      className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 bg-gray-200"
                    />
                  </div>

                  {newCountdownMode === 'countdown' && (
                    <>
                      <div>
                        <label className="text-xs font-semibold text-gray-500 block mb-1">Time Limit (Minutes)</label>
                        <input
                          type="number"
                          placeholder="25"
                          value={newCountdownMinutes}
                          onChange={(e) => setNewCountdownMinutes(e.target.value)}
                          className="w-full text-sm border rounded-xl p-2.5 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                          min="1"
                          required
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setNewCountdownMinutes('15')}
                          className="text-xs bg-gray-50 hover:bg-gray-100 text-gray-600 font-semibold py-1.5 rounded-lg border border-gray-200 transition-all cursor-pointer"
                        >
                          15 mins
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewCountdownMinutes('25')}
                          className="text-xs bg-gray-50 hover:bg-gray-100 text-gray-600 font-semibold py-1.5 rounded-lg border border-gray-200 transition-all cursor-pointer"
                        >
                          25 mins
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewCountdownMinutes('45')}
                          className="text-xs bg-gray-50 hover:bg-gray-100 text-gray-600 font-semibold py-1.5 rounded-lg border border-gray-200 transition-all cursor-pointer"
                        >
                          45 mins
                        </button>
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    className={`w-full text-white py-2.5 rounded-xl text-sm font-semibold transition-all mt-3 flex items-center justify-center space-x-2 shadow-sm cursor-pointer ${
                      newCountdownMode === 'stopwatch'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-amber-500 hover:bg-amber-600'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                    <span>{newCountdownMode === 'stopwatch' ? 'Add Stopwatch Action' : 'Create Countdown Action'}</span>
                  </button>
                </form>
              </div>

              {/* LIST OF IMMEDIATE ACTION ITEMS */}
              <div className="col-span-8 space-y-4">
                <div className="flex justify-between items-center mb-2">
                  <div>
                    <h3 className="text-base font-bold text-gray-800">Your Immediate Action Queue</h3>
                    <p className="text-xs text-gray-400">Spacebar to Pause/Resume • Drag (⋮⋮) to reorder • Stop & Log anytime</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    {countdownTimers.length > 0 && (
                      <button
                        type="button"
                        onClick={handleCopyImmediateActions}
                        className="p-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 hover:text-gray-900 transition-all cursor-pointer shadow-2xs"
                        title="Copy all remaining & completed actions"
                      >
                        {copiedImmediate ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4 text-gray-500" />
                        )}
                      </button>
                    )}
                    {countdownTimers.some(t => t.isCompleted) && (
                      <button
                        type="button"
                        onClick={() => setClearCompletedModal({
                          section: 'immediate',
                          count: countdownTimers.filter(t => t.isCompleted).length
                        })}
                        className="text-xs font-bold bg-red-50 hover:bg-red-100 text-red-600 px-3 py-1 rounded-full border border-red-200 flex items-center space-x-1 transition-all cursor-pointer"
                        title="Delete all completed immediate actions"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear Completed ({countdownTimers.filter(t => t.isCompleted).length})</span>
                      </button>
                    )}
                    <span className="text-xs font-bold bg-amber-50 text-amber-700 px-3 py-1 rounded-full border border-amber-200">
                      {countdownTimers.filter(t => !t.isCompleted).length} Active
                    </span>
                  </div>
                </div>

                {countdownTimers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className="inline-flex items-center space-x-1.5 bg-amber-50 text-amber-700 border border-amber-200 px-3 py-1 rounded-lg font-semibold"
                      title={`Remaining countdown limits (${formatTotalTime(immediateStats.remainingMins)})`}
                    >
                      <Timer className="w-3.5 h-3.5" />
                      <span>Work Remaining: <strong className="font-mono font-bold">{immediateStats.remainingMins} min</strong></span>
                    </span>
                    <span
                      className="inline-flex items-center space-x-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 rounded-lg font-semibold"
                      title={`Total logged time (${formatTotalTime(immediateStats.completedMins)})`}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>Work Completed: <strong className="font-mono font-bold">{immediateStats.completedMins} min</strong></span>
                    </span>
                  </div>
                )}

                {immediateNotice && (
                  <div className="bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold px-4 py-2.5 rounded-xl">
                    {immediateNotice}
                  </div>
                )}

                {countdownTimers.length > 0 ? (
                  <DragDropContext onDragEnd={handleCountdownDragEnd}>
                    <Droppable droppableId="countdown-timers-list">
                      {(provided) => (
                        <div
                          {...provided.droppableProps}
                          ref={provided.innerRef}
                          className="flex flex-col gap-3"
                        >
                          {countdownTimers.map((timer, index) => {
                            const isStopwatchActive = Boolean(activeTaskRef.current?.immediateId && activeTaskRef.current.immediateId === timer.id);
                            const effectiveCatId = timer.categoryId || activeCategories[0]?.id;
                            return (
                              <Draggable
                                key={timer.id}
                                draggableId={timer.id}
                                index={index}
                              >
                                {(provided, snapshot) => (
                                  <CountdownCardItem
                                    timer={timer}
                                    provided={provided}
                                    snapshot={snapshot}
                                    categories={categories}
                                    activeCategories={activeCategories}
                                    isEditing={editingCountdownId === timer.id}
                                    editingTitle={editingCountdownTitle}
                                    setEditingTitle={setEditingCountdownTitle}
                                    editingMinutes={editingCountdownMinutes}
                                    setEditingMinutes={setEditingCountdownMinutes}
                                    editingCategoryId={editingCountdownCategoryId}
                                    setEditingCategoryId={setEditingCountdownCategoryId}
                                    editingWeight={editingCountdownWeight}
                                    setEditingWeight={setEditingCountdownWeight}
                                    onSave={() => saveCountdownTimer(timer.id)}
                                    onCancelEdit={() => setEditingCountdownId(null)}
                                    onStartEdit={() => startEditingCountdown(timer)}
                                    onToggleComplete={() => toggleCountdownComplete(timer.id)}
                                    onToggleTimer={() => toggleCountdownTimer(timer.id)}
                                    onStopAndLog={(currentRem) => stopAndLogCountdown(timer, currentRem)}
                                    onManualLogCountdown={(currentRem) => openManualLogCountdown(timer, currentRem)}
                                    onRequestReset={() => requestResetCountdown(timer)}
                                    onStopAlarm={() => stopCountdownAlarm(timer.id)}
                                    onDelete={() => deleteCountdownTimer(timer.id)}
                                    isStopwatchActive={isStopwatchActive}
                                    isTimerRunning={isTimerRunning}
                                    startTimestamp={startTimestampRef.current}
                                    accumulatedMs={accumulatedMsRef.current}
                                    onStartStopwatch={() => {
                                      if (!effectiveCatId) return alert('Please create a category first.');
                                      startTimer(effectiveCatId, { immediateId: timer.id, title: timer.title, weight: timer.weight ?? 1.0 });
                                    }}
                                    onToggleGlobalTimer={toggleTimer}
                                    onStopGlobalTimer={stopTimer}
                                    onManualLogImmediate={() => manualLogImmediate(timer)}
                                  />
                                )}
                              </Draggable>
                            );
                          })}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </DragDropContext>
                ) : (
                  <div className="bg-white p-12 rounded-2xl border border-gray-100 text-center text-sm text-gray-400">
                    No immediate actions added yet. Add your first deadline task on the left!
                  </div>
                )}
              </div>

            </div>
          )}

          {/* TAB 4: LOG HISTORY */}
          {activeTab === 'history' && (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-gray-100">
                <h3 className="text-base font-bold text-gray-800">History Log Records</h3>
                <p className="text-xs text-gray-400">Modify or clean up past entries registered inside the selected date ranges</p>
              </div>

              {logs.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                        <th className="px-6 py-4">Date</th>
                        <th className="px-6 py-4">Category</th>
                        <th className="px-6 py-4">Physical Minutes</th>
                        <th className="px-6 py-4">Weight Modifier</th>
                        <th className="px-6 py-4">Activity Notes</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-sm font-medium text-gray-700">
                      {logs.map((log) => (
                        <tr key={log.id} className="hover:bg-gray-50/50">
                          <td className="px-6 py-4 text-gray-500">{log.date}</td>
                          <td className="px-6 py-4">
                            <span className="flex items-center space-x-2">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: log.color_code }} />
                              <span>{log.category_name}</span>
                            </span>
                          </td>
                          <td className="px-6 py-4 font-semibold">{log.duration_minutes} min</td>
                          <td className="px-6 py-4 font-mono text-xs font-bold text-blue-600 bg-blue-50/50 w-fit rounded-lg px-2 py-1">
                            {log.weight}x
                          </td>
                          <td className="px-6 py-4 text-gray-500 italic max-w-xs truncate">
                            {log.notes || '-'}
                          </td>
                          <td className="px-6 py-4 text-right">
                            <button
                              onClick={() => deleteLog(log.id)}
                              className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-600 transition-all"
                              title="Delete entry"
                            >
                              <Trash2 className="w-4.5 h-4.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-12 text-center text-sm text-gray-400">
                  No registered tracking logs found in this date range.
                </div>
              )}
            </div>
          )}

          {/* TAB 5: CATEGORIES (With Inline Default Weight Editor) */}
          {activeTab === 'categories' && (
            <div className="grid grid-cols-12 gap-6">

              {/* CREATE CATEGORY CARD */}
              <div className="col-span-4 bg-white p-6 rounded-2xl border border-gray-100 shadow-sm h-fit">
                <h3 className="text-base font-bold text-gray-800 mb-1">Create Tracker Category</h3>
                <p className="text-xs text-gray-400 mb-4">Add customized tasks to adapt tracking to your schedule</p>

                <form onSubmit={handleCategorySubmit} className="space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Category Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Design, Exercise, Guitar"
                      value={categoryForm.name}
                      onChange={(e) => setCategoryForm(prev => ({ ...prev, name: e.target.value }))}
                      className="w-full text-sm border rounded-xl p-2 bg-white font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Focus Type</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCategoryForm(prev => ({ ...prev, is_productive: true, default_weight: '1.0' }))}
                        className={`py-2 text-sm font-semibold rounded-xl border transition-all ${categoryForm.is_productive ? 'bg-emerald-50 border-emerald-500 text-emerald-700 shadow-sm' : 'bg-white hover:bg-gray-50'
                          }`}
                      >
                        Productive
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryForm(prev => ({ ...prev, is_productive: false, default_weight: '0.0' }))}
                        className={`py-2 text-sm font-semibold rounded-xl border transition-all ${!categoryForm.is_productive ? 'bg-amber-50 border-amber-500 text-amber-700 shadow-sm' : 'bg-white hover:bg-gray-50'
                          }`}
                      >
                        Rest/Recovery
                      </button>
                    </div>
                  </div>

                  {/* SET DEFAULT WEIGHT FOR THIS CATEGORY */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-xs font-semibold text-gray-500 block">Default Category Weight</label>
                      <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg">
                        {categoryForm.default_weight}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.0"
                      max="1.0"
                      step="0.1"
                      value={categoryForm.default_weight}
                      onChange={(e) => setCategoryForm(prev => ({ ...prev, default_weight: e.target.value }))}
                      className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 bg-gray-200"
                    />
                    <p className="text-[10px] text-gray-400 mt-1">
                      This weight will automatically be suggested whenever you pick this category.
                    </p>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Visual Code Accent</label>
                    <div className="flex items-center space-x-3">
                      <input
                        type="color"
                        value={categoryForm.color_code}
                        onChange={(e) => setCategoryForm(prev => ({ ...prev, color_code: e.target.value }))}
                        className="w-10 h-10 border-0 p-0 rounded-lg cursor-pointer bg-transparent"
                      />
                      <span className="text-sm font-mono font-medium text-gray-500 uppercase">
                        {categoryForm.color_code}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-semibold transition-all mt-2"
                  >
                    Create Custom Category
                  </button>
                </form>
              </div>

              {/* LIST OF CATEGORIES (With Inline Weight Editor) */}
              <div className="col-span-8 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="p-6 border-b border-gray-100">
                  <h3 className="text-base font-bold text-gray-800">Available Categories</h3>
                  <p className="text-xs text-gray-400">Click the pencil (✏️) on any weight to modify its default value</p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                        <th className="px-6 py-4">Color</th>
                        <th className="px-6 py-4">Category Name</th>
                        <th className="px-6 py-4">Type</th>
                        <th className="px-6 py-4">Default Weight</th>
                        <th className="px-6 py-4 text-right">Active Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-sm font-medium text-gray-700">
                      {categories.map((cat) => (
                        <tr key={cat.id} className="hover:bg-gray-50/50">
                          <td className="px-6 py-4">
                            <span className="w-5 h-5 rounded-full inline-block shadow-sm" style={{ backgroundColor: cat.color_code }} />
                          </td>
                          <td className="px-6 py-4 font-semibold">{cat.name}</td>
                          <td className="px-6 py-4">
                            <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${cat.is_productive === 1 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                              }`}>
                              {cat.is_productive === 1 ? 'Productive' : 'Rest/Recovery'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            {editingCatId === cat.id ? (
                              <div className="flex items-center space-x-2">
                                <input
                                  type="range"
                                  min="0.0"
                                  max="1.0"
                                  step="0.1"
                                  value={editingCatWeight}
                                  onChange={(e) => setEditingCatWeight(e.target.value)}
                                  className="w-20 h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 bg-gray-200"
                                />
                                <span className="font-mono text-xs font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">
                                  {editingCatWeight}x
                                </span>
                                <button
                                  onClick={() => saveCategoryWeight(cat.id)}
                                  className="p-1 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded transition-all shrink-0"
                                  title="Save weight"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setEditingCatId(null)}
                                  className="p-1 bg-gray-100 text-gray-500 hover:bg-gray-200 rounded transition-all shrink-0"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center space-x-2 group min-w-0">
                                <span className="font-mono text-xs font-bold text-blue-600 bg-blue-50/60 px-2 py-0.5 rounded">
                                  {cat.default_weight !== undefined ? Number(cat.default_weight).toFixed(1) : (cat.is_productive === 1 ? '1.0' : '0.0')}x
                                </span>
                                <button
                                  onClick={() => startEditingCategory(cat)}
                                  className="opacity-0 group-hover:opacity-100 p-1 text-gray-400 hover:text-blue-600 transition-all rounded"
                                  title="Edit default weight"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-4 text-right">
                            <button
                              onClick={() => toggleCategoryActive(cat.id, cat.is_active === 1)}
                              className={`text-xs px-3 py-1.5 rounded-lg font-semibold border transition-all ${cat.is_active === 1
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-100 hover:bg-emerald-100'
                                : 'bg-gray-100 text-gray-400 border-gray-200 hover:bg-gray-200'
                                }`}
                            >
                              {cat.is_active === 1 ? 'Active' : 'Inactive'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          )}

        </div>

      </main>

      {/* SHORT SESSION CONFIRMATION MODAL */}
      {shortSessionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center space-x-3">
              <div className="bg-amber-50 p-2.5 rounded-xl shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h4 className="text-base font-bold text-gray-800">Session Too Short</h4>
                <p className="text-xs text-gray-400">Minimum 1 minute (60s) required to save</p>
              </div>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              This session was only <strong className="text-gray-800 font-semibold">{shortSessionModal.seconds} seconds</strong>. Would you like to keep the timer running, or discard this session?
            </p>

            <div className="flex items-center space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setShortSessionModal(null)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700 transition-all cursor-pointer"
              >
                Keep Running
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShortSessionModal(null);
                  await resetTimerData();
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-red-500 hover:bg-red-600 text-xs font-semibold text-white transition-all shadow-sm cursor-pointer"
              >
                Discard Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SAVE SESSION CONFIRMATION MODAL (Eliminates the glitch completely) */}
      {saveConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center space-x-3">
              <div className="bg-emerald-50 p-2.5 rounded-xl shrink-0">
                <CheckCircle className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <h4 className="text-base font-bold text-gray-800">Save Timer Session</h4>
                <p className="text-xs text-gray-400">Log this completed focus time</p>
              </div>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              Stop timer and save <strong className="text-gray-800 font-semibold">{saveConfirmModal.duration} minutes</strong> to <strong className="text-gray-800 font-semibold">{saveConfirmModal.categoryName}</strong> ({saveConfirmModal.weight}x weight)?
            </p>

<div className="flex items-center space-x-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSaveConfirmModal(null)}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700 transition-all cursor-pointer"
                      >
                        Keep Running (Esc)
                      </button>
                      <button
                        type="button"
                        autoFocus
                        onClick={handleConfirmSaveSession}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-all shadow-sm cursor-pointer flex items-center justify-center space-x-1.5"
                      >
                        <span>Save Session</span>
                        <span className="text-[10px] font-mono bg-emerald-700/80 px-1.5 py-0.5 rounded text-white/90">↵ Enter</span>
                      </button>
                    </div>
            </div>
          </div>
        )}

      {/* IMMEDIATE ACTION COUNTDOWN LOG & SHRINK CONFIRMATION MODAL */}
      {countdownLogModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center space-x-3">
              <div className="bg-blue-50 p-2.5 rounded-xl shrink-0">
                <CheckCircle className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <h4 className="text-base font-bold text-gray-800">
                  {countdownLogModal.isManual ? 'Log Minutes' : 'Stop & Log Time'}
                </h4>
                <p className="text-xs text-gray-400 truncate max-w-[230px]">{countdownLogModal.title}</p>
              </div>
            </div>

            <div className="bg-gray-50 rounded-xl p-3 border border-gray-100 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-gray-500 font-semibold">
                  {countdownLogModal.isManual
                    ? `Minutes (1 – ${countdownLogModal.oldTotalMinutes}):`
                    : 'Time to Log:'}
                </span>
                {countdownLogModal.isManual ? (
                  <input
                    type="number"
                    min="1"
                    max={countdownLogModal.oldTotalMinutes}
                    step="1"
                    autoFocus
                    placeholder={`1–${countdownLogModal.oldTotalMinutes}`}
                    value={countdownLogModal.loggedMinutes}
                    onChange={(e) => {
                      const val = e.target.value;
                      const parsed = Number(val);
                      const valid = Number.isInteger(parsed) && parsed > 0 && parsed <= countdownLogModal.oldTotalMinutes;
                      const nextTotal = valid ? countdownLogModal.oldTotalMinutes - parsed : countdownLogModal.oldTotalMinutes;
                      setCountdownLogModal(prev => ({
                        ...prev,
                        loggedMinutes: val,
                        newTotalMinutes: nextTotal,
                        isFinishAll: valid && nextTotal <= 0
                      }));
                    }}
                    className="w-20 text-center font-mono font-bold text-xs border border-blue-300 rounded-lg px-2 py-1 bg-white text-emerald-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                ) : (
                  <span className="font-mono font-extrabold text-sm text-emerald-600">
                    {countdownLogModal.loggedMinutes} minutes
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-gray-500 font-semibold">Category:</span>
                <select
                  value={countdownLogModal.categoryId}
                  onChange={(e) => setCountdownLogModal(prev => ({ ...prev, categoryId: e.target.value }))}
                  className="text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  {activeCategories.map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-gray-500 font-semibold">Weight (0 – 1):</span>
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.1"
                  autoFocus={!countdownLogModal.isManual}
                  onFocus={(e) => e.target.select()}
                  value={countdownLogModal.weight}
                  onChange={(e) => setCountdownLogModal(prev => ({ ...prev, weight: e.target.value }))}
                  className="w-20 text-center font-mono font-bold text-xs border border-blue-300 rounded-lg px-2 py-1 bg-white text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {(() => {
              const parsed = Number(countdownLogModal.loggedMinutes);
              const isManualInvalid = countdownLogModal.isManual
                && countdownLogModal.loggedMinutes !== ''
                && (!Number.isInteger(parsed) || parsed <= 0 || parsed > countdownLogModal.oldTotalMinutes);

              if (isManualInvalid) {
                return (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                    Enter a whole number between <strong>1</strong> and <strong>{countdownLogModal.oldTotalMinutes}</strong> minutes.
                  </div>
                );
              }
              if (countdownLogModal.isManual && countdownLogModal.loggedMinutes === '') {
                return (
                  <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-600 font-medium">
                    Enter minutes to subtract from your <strong>{countdownLogModal.oldTotalMinutes}m</strong> timer limit.
                  </div>
                );
              }
              return (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium leading-relaxed">
                  {countdownLogModal.isFinishAll ? (
                    <span>
                      Full time logged! This immediate action will be marked as <strong>Completed</strong>.
                    </span>
                  ) : (
                    <span>
                      Timer limit will be permanently reduced from <strong>{countdownLogModal.oldTotalMinutes}m</strong> to <strong>{countdownLogModal.newTotalMinutes}m</strong>.
                    </span>
                  )}
                </div>
              );
            })()}

            <div className="flex items-center space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setCountdownLogModal(null)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700 transition-all cursor-pointer"
              >
                Cancel (Esc)
              </button>
              <button
                type="button"
                onClick={handleConfirmCountdownLog}
                className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-all shadow-sm cursor-pointer flex items-center justify-center space-x-1.5"
              >
                <span>Confirm & Log</span>
                <span className="text-[10px] font-mono bg-emerald-700/80 px-1.5 py-0.5 rounded text-white/90">↵ Enter</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLEAR ALL COMPLETED CONFIRMATION MODAL */}
      {clearCompletedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center space-x-3">
              <div className="bg-red-50 p-2.5 rounded-xl shrink-0">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h4 className="text-base font-bold text-gray-800">
                  Clear Completed {clearCompletedModal.section === 'tasks' ? 'Tasks' : 'Actions'}
                </h4>
                <p className="text-xs text-gray-400">This action cannot be undone</p>
              </div>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              Permanently delete <strong className="text-gray-800 font-semibold">{clearCompletedModal.count} completed {clearCompletedModal.count === 1 ? 'item' : 'items'}</strong> from{' '}
              <strong className="text-gray-800 font-semibold">
                {clearCompletedModal.section === 'tasks' ? 'Tasks / To-Do' : 'Immediate Action'}
              </strong>? Your logged time history, charts, and analytics will remain completely safe.
            </p>

            <div className="flex items-center space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setClearCompletedModal(null)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700 transition-all cursor-pointer"
              >
                Cancel (Esc)
              </button>
              <button
                type="button"
                autoFocus
                onClick={handleConfirmClearCompleted}
                className="flex-1 py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold text-white transition-all shadow-sm cursor-pointer flex items-center justify-center space-x-1.5"
              >
                <span>Clear All</span>
                <span className="text-[10px] font-mono bg-red-700/80 px-1.5 py-0.5 rounded text-white/90">↵ Enter</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESET CONFIRMATION MODAL (For both Stopwatch & Countdown Timers) */}
      {resetConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center space-x-3">
              <div className="bg-amber-50 p-2.5 rounded-xl shrink-0">
                <RotateCcw className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h4 className="text-base font-bold text-gray-800">{resetConfirmModal.title}</h4>
                <p className="text-xs text-gray-400">Confirmation required</p>
              </div>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              {resetConfirmModal.message}
            </p>

            <div className="flex items-center space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setResetConfirmModal(null)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700 transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (resetConfirmModal.type === 'countdown') {
                    resetCountdownTimer(resetConfirmModal.id);
                  } else if (resetConfirmModal.type === 'stopwatch') {
                    await resetTimerData();
                  }
                  setResetConfirmModal(null);
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-xs font-semibold text-white transition-all shadow-sm cursor-pointer"
              >
                Reset Timer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
