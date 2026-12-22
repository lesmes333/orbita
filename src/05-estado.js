  /* ───────────── estado ───────────── */
  const SORTS = ['az', 'za', 'naz', 'nza', 'def'];
  const UI = (() => { const u = ls.get(K.ui, null); return u && typeof u === 'object' ? u : {}; })();
  const S = {
    lang: (() => { const l = ls.raw(K.lang); return l === 'en' || l === 'es' ? l : (navigator.language || '').toLowerCase().startsWith('en') ? 'en' : 'es'; })(),
    theme: ls.raw(K.theme) === 'light' ? 'light' : 'dark',
    cfg: loadCfg(), view: 'home', tab: 'non', search: '', initial: null, sort: SORTS.includes(UI.sort) ? UI.sort : 'az', filters: { verified: UI.filters?.verified !== false, private: UI.filters?.private !== false, nopic: UI.filters?.nopic !== false },
    me: null, scan: null, lostLog: [], leftLog: [], hist: [], part: null, cached: null, confirming: false, historyEpoch: 0,
    cats: { non: [], lost: [], gained: [], fans: [], mutual: [], white: [], left: [] },
    idx: { fIds: new Set(), fNames: new Set(), gIds: new Set() }, byId: new Map(), byName: new Map(),
    selected: new Set(), whitelist: [], wIds: new Set(), wNames: new Set(), job: null,
  };
  const TABS = [['sum', 'tSum'], ['non', 'tNon'], ['lost', 'tLost'], ['gained', 'tGained'], ['fans', 'tFans'], ['mutual', 'tMutual'], ['white', 'tWhite'], ['left', 'tLeft']];
  const t = (k, ...a) => { let s = (T[S.lang] || T.es)[k] ?? T.es[k] ?? k; for (const v of a) s = s.replace('%s', v); return s; };
  const nf = n => Number(n).toLocaleString(S.lang);
  // El navegador ralentiza los temporizadores de las pestañas ocultas (hasta uno por minuto). Un worker no sufre ese freno;
  // si la página no permite crearlo, queda el temporizador normal. Las esperas duran lo mismo: solo dejan de alargarse.
  const ticker = (() => {
    const cbs = new Map(); let w = null, n = 0;
    try {
      const url = URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data[0]),e.data[1])'], { type: 'text/javascript' }));
      w = new Worker(url); setTimeout(() => URL.revokeObjectURL(url), 10000);
      w.onmessage = e => { const f = cbs.get(e.data); cbs.delete(e.data); f?.(); };
      w.onerror = e => { e.preventDefault?.(); w = null; };
    } catch { w = null; }
    return (ms, done) => { if (!w) return; const id = ++n; cbs.set(id, done); w.postMessage([id, ms]); };
  })();
  const sleep = ms => new Promise(r => { setTimeout(r, ms); ticker(ms, r); });
  const jitter = (ms, f) => ms * (1 + Math.random() * f);
  const lower = s => (typeof s === 'string' ? s : '').toLowerCase();
  const coll = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const savePrefs = () => ls.set(K.ui, { sort: S.sort, filters: S.filters });
  // Para buscar y ordenar: sin mayúsculas ni acentos, y con las «letras decorativas» (𝓐𝓷𝓪, Ａｎａ) convertidas a letras normales.
  const fold = s => str(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u3164\u115f\u1160\uffa0]/g, ' ').toLowerCase();
  const SYM = '✦', NUM = '0–9';
  const initialOf = k => { const ch = [...k][0] || ''; return /[a-z]/.test(ch) ? ch.toUpperCase() : /\d/.test(ch) ? NUM : /\p{L}/u.test(ch) ? ch.toLocaleUpperCase() : SYM; };
  const rank = g => (g === SYM ? 0 : g === NUM ? 1 : /^[A-Z]$/.test(g) ? 2 : 3); // símbolos, números, A–Z y después otros alfabetos
  const cmpGroup = (a, b) => rank(a) - rank(b) || coll.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
  const groupLabel = g => (g === SYM ? SYM + ' ' + t('grpSym') : g === NUM ? NUM + ' · ' + t('grpNum') : g);
  const fmtDur = ms => { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return s + ' s'; const m = Math.round(s / 60); if (m < 60) return m + ' min'; return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); };
  const fmtClock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return s < 60 ? s + ' s' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fmtDate = ts => new Date(ts).toLocaleString(S.lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmtAgo = ts => { const d = Math.floor((Date.now() - ts) / DAY); try { return new Intl.RelativeTimeFormat(S.lang, { numeric: 'auto' }).format(-d, 'day'); } catch { return fmtDate(ts); } };
  const jobActive = () => !!S.job && !S.job.finished;
  const numLs = k => { const n = Number(ls.raw(k) || 0); return Number.isFinite(n) ? n : 0; };
  const blockedLeft = () => Math.max(0, numLs(K.blocked) - Date.now());
  const scanBlockedLeft = () => Math.max(0, numLs(K.scanBlocked) - Date.now());
  const setScanBlocked = () => ls.set(K.scanBlocked, String(Date.now() + SCAN_COOLDOWN));
  function setBlocked() { // enfriamiento creciente: 2 h, 4 h, 8 h… hasta 24 h
    const prev = ls.get(K.blockLvl, null), lvl = prev && typeof prev.n === 'number' && Date.now() - prev.at < 2 * DAY ? Math.min(prev.n + 1, 4) : 0;
    ls.set(K.blockLvl, { n: lvl, at: Date.now() });
    ls.set(K.blocked, String(Date.now() + Math.min(BLOCK_MAX, BLOCK_BASE * 2 ** lvl)));
  }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // límite: ventana móvil de 24 h por cuenta; cuenta cada petición de unfollow enviada
  const dailyKey = () => K.daily + ':' + (api.uid() || 'anon');
  const dailyList = () => { const a = ls.get(dailyKey(), []), min = Date.now() - DAY; return Array.isArray(a) ? a.filter(x => typeof x === 'number' && x > min) : []; };
  const dailyCount = () => dailyList().length;
  const bumpDaily = () => { const key = dailyKey(), ts = Date.now(); return ls.set(key, [...dailyList(), ts]) ? { key, ts } : null; };
  const refundDaily = slot => { const a = ls.get(slot.key, []); const i = Array.isArray(a) ? a.lastIndexOf(slot.ts) : -1; if (i >= 0) { a.splice(i, 1); ls.set(slot.key, a); } };
  const estUnfollow = (n, c = S.cfg) => n <= 0 ? 0 : ((n - 1) * c.unfollowDelay * 1.125 + Math.floor((n - 1) / c.unfollowPauseEvery) * c.unfollowPause) * SCALE + n * 1100;

