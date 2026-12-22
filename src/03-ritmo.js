  /* ───────────── ajustes ───────────── */
  const PRESETS = {
    safe:     { scanDelay: 1800, scanPause: 15000, scanPauseEvery: 10, unfollowDelay: 7000, unfollowPause: 420000, unfollowPauseEvery: 5, maxPerDay: 150 },
    balanced: { scanDelay: 1000, scanPause: 10000, scanPauseEvery: 15, unfollowDelay: 4000, unfollowPause: 210000, unfollowPauseEvery: 5, maxPerDay: 250 },
    fast:     { scanDelay: 600,  scanPause: 6000,  scanPauseEvery: 20, unfollowDelay: 2500, unfollowPause: 90000,  unfollowPauseEvery: 5, maxPerDay: 400 },
  };
  const LIMITS = { scanDelay: [500, 60000], scanPause: [4000, 600000], scanPauseEvery: [3, 100], pageSize: [12, 200], unfollowDelay: [1000, 120000], unfollowPause: [70000, 3600000], unfollowPauseEvery: [1, 50], maxPerDay: [1, 1000] };
  const INT_KEYS = ['scanPauseEvery', 'pageSize', 'unfollowPauseEvery', 'maxPerDay'];
  const clampCfg = c => { for (const k in LIMITS) { const [a, b] = LIMITS[k]; let v = Number(c[k]); if (!Number.isFinite(v)) v = a; if (INT_KEYS.includes(k)) v = Math.round(v); c[k] = Math.min(b, Math.max(a, v)); } return c; };
  function loadCfg() {
    const base = { ...PRESETS.balanced, pageSize: 50 };
    const saved = ls.get(K.cfg, null);
    if (saved && typeof saved === 'object') return clampCfg({ ...base, ...saved });
    const old = ls.get(K.oldTimings, null); // migración desde la versión original
    if (old && typeof old === 'object') return clampCfg({ ...base, scanDelay: old.timeBetweenSearchCycles ?? base.scanDelay, scanPause: old.timeToWaitAfterFiveSearchCycles ?? base.scanPause, unfollowDelay: old.timeBetweenUnfollows ?? base.unfollowDelay, unfollowPause: old.timeToWaitAfterFiveUnfollows ?? base.unfollowPause, pageSize: old.usersPerSearchCycle ?? 50 });
    return base;
  }

