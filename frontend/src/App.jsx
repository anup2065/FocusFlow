import { useEffect, useState, useRef } from 'react';
import {
  Play, Pause, RotateCcw, Plus, Trash2, Calendar,
  TrendingUp, Award, Clock, Flame, CheckCircle, AlertTriangle
} from 'lucide-react';
import {
  PieChart, Pie, Cell, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend
} from 'recharts';
// Helper to extract exact YYYY-MM-DD in local time (ignoring UTC offsets)
const formatLocalDate = (dateObj) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
function App() {
  // Navigation State
  const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'history', 'categories'

  // Data States
  const [categories, setCategories] = useState([]);
  const [logs, setLogs] = useState([]);
  const [analytics, setAnalytics] = useState({
    totalMinutes: 0,
    productiveMinutes: 0,
    productivityRatio: 0,
    focusBlocks: 0,
    consistencyScore: 0,
    momentumScore: 0,
    dailyBreakdown: {}
  });

  // Timer States
  const [timerCategory, setTimerCategory] = useState(null);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const timerRef = useRef(null);
  const accumulatedMsRef = useRef(0);
  const startTimestampRef = useRef(null);

  // Manual Log Entry State (Updated default date to local time)
  const [manualForm, setManualForm] = useState({
    category_id: '',
    duration_minutes: '',
    date: formatLocalDate(new Date()),
    notes: '',
    weight: '1.0'
  });

  // Custom Category Creation State
  const [categoryForm, setCategoryForm] = useState({
    name: '',
    is_productive: true,
    color_code: '#3b82f6'
  });

  // Reminders & Date Range States
  const [missingDays, setMissingDays] = useState([]);
  const [dateRange, setDateRange] = useState({
    startDate: getDaysAgoDate(6), // Last 7 days by default
    endDate: getDaysAgoDate(0)
  });

  // ==========================================
  // UTILITY HELPERS
  // ==========================================
  // Updated to use local time formatting
  function getDaysAgoDate(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return formatLocalDate(d);
  }

  // ==========================================
  // DATA FETCHING FUNCTIONS
  // ==========================================
  const fetchAllData = async () => {
    try {
      // 1. Fetch Categories
      const catRes = await fetch('http://localhost:5000/api/categories');
      const catData = await catRes.json();
      setCategories(catData);

      // Auto-select first active category for manual logging form if empty
      const activeCats = catData.filter(c => c.is_active === 1);
      if (activeCats.length > 0 && !manualForm.category_id) {
        setManualForm(prev => ({ ...prev, category_id: activeCats[0].id.toString() }));
      }

      // 2. Fetch Logs for selected range
      const logsRes = await fetch(`http://localhost:5000/api/logs?startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`);
      const logsData = await logsRes.json();
      setLogs(logsData);

      // 3. Fetch Analytics
      const anaRes = await fetch(`http://localhost:5000/api/analytics?startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`);
      const anaData = await anaRes.json();
      setAnalytics(anaData);

      // 4. Check for Missing Days (Only counting AFTER your very first log)
      const last7DaysLogs = await fetch(`http://localhost:5000/api/logs?startDate=${getDaysAgoDate(6)}&endDate=${getDaysAgoDate(0)}`);
      const last7DaysData = await last7DaysLogs.json();

      const allLogsRes = await fetch('http://localhost:5000/api/logs');
      const allLogs = await allLogsRes.json();

      let oldestLogDate = null;
      if (allLogs.length > 0) {
        oldestLogDate = allLogs[allLogs.length - 1].date;
      }

      const loggedDates = new Set(last7DaysData.map(log => log.date));
      const missing = [];

      if (oldestLogDate) {
        // Change i = 0 to i = 1 to ignore today's active day
        for (let i = 1; i < 7; i++) {
          const dateStr = getDaysAgoDate(i);
          if (dateStr >= oldestLogDate && !loggedDates.has(dateStr)) {
            missing.push(dateStr);
          }
        }
      }
      setMissingDays(missing.reverse());

    } catch (err) {
      console.error("Error loading application data:", err);
    }
  };

  // Fetch timer state separately on initial load
  const fetchTimerState = async () => {
    try {
      const res = await fetch('http://localhost:5000/api/timer');
      const data = await res.json();

      if (data.is_running === 1 || data.accumulated_minutes > 0) {
        setTimerCategory(data.category_id);
        setIsTimerRunning(data.is_running === 1);
        accumulatedMsRef.current = data.accumulated_minutes * 60 * 1000;

        if (data.is_running === 1) {
          startTimestampRef.current = new Date(data.start_time).getTime();
          const elapsedMs = Date.now() - startTimestampRef.current + accumulatedMsRef.current;
          setTimerSeconds(Math.floor(elapsedMs / 1000));
        } else {
          setTimerSeconds(data.accumulated_minutes * 60);
        }
      }
    } catch (err) {
      console.error("Error loading timer state:", err);
    }
  };

  useEffect(() => {
    fetchAllData();
  }, [dateRange]);

  useEffect(() => {
    fetchTimerState();
  }, []);

  // ==========================================
  // LIVE TIMER TICKING LOGIC
  // ==========================================
  useEffect(() => {
    if (isTimerRunning && timerCategory) {
      timerRef.current = setInterval(() => {
        const elapsedSinceStart = Date.now() - startTimestampRef.current;
        const totalMs = elapsedSinceStart + accumulatedMsRef.current;
        setTimerSeconds(Math.floor(totalMs / 1000));
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isTimerRunning, timerCategory]);

  // Spacebar to Pause/Resume
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space' && timerCategory && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'SELECT') {
        e.preventDefault();
        toggleTimer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isTimerRunning, timerCategory]);

  // Save active timer state helper
  const syncTimerToBackend = async (catId, start, accMin, running) => {
    await fetch('http://localhost:5000/api/timer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category_id: catId,
        start_time: start ? new Date(start).toISOString() : null,
        accumulated_minutes: accMin,
        is_running: running ? 1 : 0
      })
    });
  };

  const startTimer = async (catId) => {
    const now = Date.now();
    setTimerCategory(catId);
    setIsTimerRunning(true);
    startTimestampRef.current = now;
    setTimerSeconds(Math.floor(accumulatedMsRef.current / 1000));
    await syncTimerToBackend(catId, now, Math.round(accumulatedMsRef.current / 60000), true);
  };

  const toggleTimer = async () => {
    if (isTimerRunning) {
      // Pause
      const elapsedSinceStart = Date.now() - startTimestampRef.current;
      accumulatedMsRef.current += elapsedSinceStart;
      setIsTimerRunning(false);
      const accMin = Math.round(accumulatedMsRef.current / 60000);
      await syncTimerToBackend(timerCategory, null, accMin, false);
    } else {
      // Resume
      const now = Date.now();
      setIsTimerRunning(true);
      startTimestampRef.current = now;
      await syncTimerToBackend(timerCategory, now, Math.round(accumulatedMsRef.current / 60000), true);
    }
  };

  // Helper to clear timer state locally and on backend
  const resetTimerData = async () => {
    setTimerCategory(null);
    setIsTimerRunning(false);
    setTimerSeconds(0);
    accumulatedMsRef.current = 0;
    startTimestampRef.current = null;
    await syncTimerToBackend(null, null, 0, false);
  };

  const stopTimer = async () => {
    if (!timerCategory) return;

    let totalMs = accumulatedMsRef.current;
    if (isTimerRunning) {
      totalMs += (Date.now() - startTimestampRef.current);
    }
    const totalSeconds = Math.floor(totalMs / 1000);

    if (totalSeconds < 60) {
      alert(`Session was only ${totalSeconds} seconds. A minimum of 1 minute is required.`);
      await resetTimerData();
      return;
    }

    const totalMinutes = Math.round(totalSeconds / 60);

    // --- UPDATED WEIGHT LOGIC ---
    const activeCat = categories.find(c => c.id === timerCategory);
    let weight = 1.0;

    // Only prompt for weight if it's NOT Study or Coding
    const isCoreTask = activeCat?.name === 'Study' || activeCat?.name === 'Coding';
    const isProductive = activeCat?.is_productive === 1;

    if (isProductive && !isCoreTask) {
      const inputWeight = window.prompt(
        `Enter the weight/significance of this ${totalMinutes}m task (0.0 to 1.0):`,
        "0.5"
      );
      if (inputWeight === null) return; // User clicked cancel
      weight = parseFloat(inputWeight);
      if (isNaN(weight)) weight = 1.0;
      weight = Math.min(Math.max(weight, 0), 1); // Keep between 0 and 1
    }
    // --- END OF UPDATED WEIGHT LOGIC ---

    const confirmSave = window.confirm(`Save ${totalMinutes}m to ${activeCat?.name} with ${weight}x weight?`);
    if (!confirmSave) return;

    await fetch('http://localhost:5000/api/logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category_id: timerCategory,
        duration_minutes: totalMinutes,
        date: formatLocalDate(new Date()),
        notes: 'Session timed via stopwatch',
        weight: weight
      })
    });

    await resetTimerData();
    fetchAllData();
  };

  const resetTimer = async () => {
    if (!timerCategory) return;
    const confirmReset = window.confirm("Are you sure you want to reset the stopwatch? All unlogged active minutes on this current run will be lost.");
    if (!confirmReset) return;

    await resetTimerData();
  };

  // ==========================================
  // MUTATIONS (MANUAL ENTRY, CUSTOM CATS)
  // ==========================================
  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualForm.category_id || !manualForm.duration_minutes) return;

    await fetch('http://localhost:5000/api/logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(manualForm)
    });

    setManualForm(prev => ({ ...prev, duration_minutes: '', notes: '', weight: '1.0' }));
    fetchAllData();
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
      setCategoryForm({ name: '', is_productive: true, color_code: '#3b82f6' });
      fetchAllData();
    } else {
      const err = await res.json();
      alert(err.error);
    }
  };

  const toggleCategoryActive = async (id, currentActive) => {
    await fetch(`http://localhost:5000/api/categories/${id}/toggle`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !currentActive })
    });
    fetchAllData();
  };

  const deleteLog = async (id) => {
    if (!window.confirm("Delete this time entry?")) return;
    await fetch(`http://localhost:5000/api/logs/${id}`, { method: 'DELETE' });
    fetchAllData();
  };

  // ==========================================
  // CHART PREPARATION DATA
  // ==========================================
  const activeCategories = categories.filter(c => c.is_active === 1);

  // Pie Data (Sum of categories in current period)
  const pieDataMap = {};
  logs.forEach(log => {
    pieDataMap[log.category_name] = (pieDataMap[log.category_name] || 0) + log.duration_minutes;
  });
  const pieData = Object.keys(pieDataMap).map(name => {
    const cat = categories.find(c => c.name === name);
    return {
      name,
      value: pieDataMap[name],
      color: cat ? cat.color_code : '#cbd5e1'
    };
  });

  // Stacked Bar Data (Minutes grouped by Date)
  const dateMap = {};
  let curr = new Date(dateRange.startDate);
  const end = new Date(dateRange.endDate);
  while (curr <= end) {
    const dateStr = curr.toISOString().split('T')[0];
    dateMap[dateStr] = { date: dateStr };
    curr.setDate(curr.getDate() + 1);
  }

  logs.forEach(log => {
    if (dateMap[log.date]) {
      dateMap[log.date][log.category_name] = (dateMap[log.date][log.category_name] || 0) + log.duration_minutes;
    }
  });
  const barData = Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));

  // Custom Heatmap calculations (Last 365 Days using Continuous Ratio Spectrum)
  const heatmapGrid = [];
  const today = new Date();
  const startYearDate = new Date();
  startYearDate.setDate(today.getDate() - 364);

  let tempDate = new Date(startYearDate);
  // Set hours to noon to align perfectly with the backend
  tempDate.setHours(12, 0, 0, 0);
  today.setHours(12, 0, 0, 0);

  while (tempDate <= today) {
    const formatted = formatLocalDate(tempDate); 
    
    const dayData = (analytics.heatmapBreakdown && analytics.heatmapBreakdown[formatted]) || { productive: 0, total: 0 };
    
    const ratio = dayData.total > 0 ? (dayData.productive / dayData.total) : null;
    
    heatmapGrid.push({ 
      date: formatted, 
      ratio,  
      total: dayData.total,
      productive: dayData.productive
    });
    tempDate.setDate(tempDate.getDate() + 1);
  }
  // Format stopwatch seconds nicely -> HH:MM:SS
  const formatTimer = (totalSec) => {
    const h = Math.floor(totalSec / 3600).toString().padStart(2, '0');
    const m = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
    const s = (totalSec % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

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
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs uppercase font-semibold text-slate-400">
                Active Timer
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
            </div>
            <div className="text-2xl font-mono font-bold tracking-wider mb-2">
              {formatTimer(timerSeconds)}
            </div>
            <div className="text-xs text-slate-300 truncate font-medium">
              Category: {categories.find(c => c.id === timerCategory)?.name}
            </div>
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
          <div className="bg-amber-50 border-b border-amber-100 px-6 py-3 flex items-center justify-between text-amber-800 shrink-0">
            <div className="flex items-center space-x-3 text-sm font-medium">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                You missed logging activities for: <strong className="font-semibold">{missingDays.join(', ')}</strong>. Keep your habit streak alive!
              </span>
            </div>
            <button
              onClick={() => {
                setManualForm(prev => ({ ...prev, date: missingDays[0] }));
                alert(`Manual logging date shifted to missing day: ${missingDays[0]}`);
              }}
              className="text-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold px-3 py-1.5 rounded-lg transition-all"
            >
              Log First Missed Day
            </button>
          </div>
        )}

        {/* TOP STATUS BAR */}
        <header className="bg-white border-b border-gray-100 px-8 py-5 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-xl font-bold text-gray-800 capitalize">
              {activeTab === 'dashboard' ? 'Dashboard Overview' : activeTab === 'history' ? 'Time Log History' : 'Manage Custom Categories'}
            </h2>
            <p className="text-xs text-gray-500">Track and refine your daily routines</p>
          </div>

          {/* DATE PICKER RANGE FILTER */}
          <div className="flex items-center space-x-2">
            {/* ADDED: "Today" Filter Button */}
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
                    {/* Shows N/A on single-day views instead of 100/100 */}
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
                    <span className="text-xs text-gray-400 font-semibold uppercase block">Focus Blocks (25m) </span>
                    <span className="text-2xl font-bold text-gray-800">{analytics.focusBlocks} blocks</span>
                  </div>
                </div>
              </div>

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
                          {formatTimer(timerSeconds)}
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
                            const isCore = selectedCat?.name === 'Study' || selectedCat?.name === 'Coding';
                            setManualForm(prev => ({
                              ...prev,
                              category_id: selectedId,
                              weight: isCore ? '1.0' : prev.weight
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

                      {/* ADDED PRODUCTIVITY WEIGHT FIELD */}
                      {/* PRODUCTIVITY WEIGHT FIELD (AUTO-LOCKS FOR STUDY/CODING) */}
                      {(() => {
                        const selectedCat = categories.find(c => c.id.toString() === manualForm.category_id);
                        const isCore = selectedCat?.name === 'Study' || selectedCat?.name === 'Coding';
                        const currentWeight = isCore ? '1.0' : manualForm.weight;

                        return (
                          <div>
                            <div className="flex justify-between items-center mb-1">
                              <label className="text-xs font-semibold text-gray-500 block">Productivity Weight</label>
                              <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg">
                                {currentWeight}x
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0.0"
                              max="1.0"
                              step="0.1"
                              value={currentWeight}
                              disabled={isCore}
                              onChange={(e) => setManualForm(prev => ({ ...prev, weight: e.target.value }))}
                              className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-600 ${isCore ? 'bg-gray-100 opacity-50 cursor-not-allowed' : 'bg-gray-200'
                                }`}
                            />
                            {isCore && (
                              <p className="text-[10px] text-gray-400 mt-1">
                                Core tasks (Study/Coding) are automatically locked at 1.0x weight.
                              </p>
                            )}
                          </div>
                        );
                      })()}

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

                {/* VISUAL CHARTS (PIE AND STACKED BAR) */}
                <div className="col-span-8 grid grid-cols-2 gap-6">

                  {/* PIE CHART */}
                  <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm flex flex-col">
                    <h3 className="text-base font-bold text-gray-800 mb-1">Proportion Distribution</h3>
                    <p className="text-xs text-gray-400 mb-4">Total split of logged hours across the range</p>

                    <div className="flex-1 min-h-[220px]">
                      {pieData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={pieData}
                              cx="50%"
                              cy="50%"
                              innerRadius={60}
                              outerRadius={80}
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
                      ) : (
                        <div className="h-full flex items-center justify-center text-sm text-gray-400">
                          No logged minutes registered in this range.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* STACKED BAR CHART */}
                  <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm flex flex-col">
                    <h3 className="text-base font-bold text-gray-800 mb-1">Daily Breakdown</h3>
                    <p className="text-xs text-gray-400 mb-4">Volume comparison across active days</p>

                    <div className="flex-1 min-h-[220px]">
                      {logs.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={barData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                            <XAxis dataKey="date" tickFormatter={(str) => str.slice(5)} tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#94a3b8' }} />
                            <YAxis tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#94a3b8' }} />
                            <Tooltip formatter={(value) => `${value} min`} />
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
                  <div className="flex flex-col flex-wrap h-24 gap-1 select-none min-w-[700px] content-start">
                    {heatmapGrid.map((day, idx) => {
                      // Determine background style dynamically
                      let style = {};
                      let tooltipText = `${day.date}: No logged time (Day off)`;

                      if (day.ratio !== null) {
                        // Hue goes from 0 (Red) to 120 (Green)
                        const hue = day.ratio * 120;
                        // Dynamically drop lightness from 50% (for Red) to 35% (for Solid Green)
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
            </>
          )}

          {/* TAB 2: LOG HISTORY */}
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

          {/* TAB 3: CATEGORIES */}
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
                        onClick={() => setCategoryForm(prev => ({ ...prev, is_productive: true }))}
                        className={`py-2 text-sm font-semibold rounded-xl border transition-all ${categoryForm.is_productive ? 'bg-emerald-50 border-emerald-500 text-emerald-700 shadow-sm' : 'bg-white hover:bg-gray-50'
                          }`}
                      >
                        Productive
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryForm(prev => ({ ...prev, is_productive: false }))}
                        className={`py-2 text-sm font-semibold rounded-xl border transition-all ${!categoryForm.is_productive ? 'bg-amber-50 border-amber-500 text-amber-700 shadow-sm' : 'bg-white hover:bg-gray-50'
                          }`}
                      >
                        Rest/Recovery
                      </button>
                    </div>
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

              {/* LIST OF CATEGORIES */}
              <div className="col-span-8 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="p-6 border-b border-gray-100">
                  <h3 className="text-base font-bold text-gray-800">Available Categories</h3>
                  <p className="text-xs text-gray-400">Toggle active states or view defined settings below</p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                        <th className="px-6 py-4">Color</th>
                        <th className="px-6 py-4">Category Name</th>
                        <th className="px-6 py-4">Type</th>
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
    </div>
  );
}

export default App;