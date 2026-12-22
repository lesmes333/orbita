  /* ───────────── control de tareas ───────────── */
  const CANCEL = Symbol('cancel'), CHANGED = Symbol('account-changed'), SESSION = Symbol('session');
  async function wait(ms, job, label) {
    let left = ms * SCALE, last = performance.now();
    while (left > 0) {
      if (job.cancelled) throw CANCEL;
      job.wait = label ? { label, left } : null;
      if (label || job.paused) renderStatus();
      await sleep(Math.min(250, left));
      const now = performance.now(); if (!job.paused) left -= now - last; last = now;
    }
    job.wait = null;
  }
  // Espera mientras la tarea esté en pausa o no haya conexión (corte de red, equipo recién despertado).
  async function whilePaused(job) {
    const offline = () => !DEMO && navigator.onLine === false;
    while (job.paused || offline()) {
      if (job.cancelled) throw CANCEL;
      job.wait = job.paused ? null : { label: 'wOffline', left: 0 }; renderStatus();
      await sleep(400);
    }
    job.wait = null;
    if (job.cancelled) throw CANCEL;
  }
  // Mientras hay una tarea y la pestaña está a la vista, se pide al sistema que no entre en reposo.
  let lock = null, asking = false;
  async function keepAwake() {
    const want = jobActive() && document.visibilityState === 'visible';
    if (!want) { const l = lock; lock = null; l?.release?.().catch(() => {}); return; }
    if (lock || asking || !navigator.wakeLock) return;
    asking = true;
    try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
    asking = false;
    if (!jobActive()) keepAwake();
  }
  document.addEventListener('visibilitychange', keepAwake);
  function cancelJob(job) { job.cancelled = true; job.controller?.abort(); }

  const partOk = (p, uid) => p && p.uid === uid && Number.isFinite(p.at) && Date.now() - p.at < PART_TTL && Array.isArray(p.followers) && Array.isArray(p.following) && (p.phase === 'following' || (p.phase === 'followers' && !!p.cursor));
  async function runScan(opt) {
    const resume = opt?.resume === true; // los botones pasan aquí su evento
    if (jobActive() || S.confirming) return;
    if (scanBlockedLeft()) return toast(t('scanBlocked', fmtDur(scanBlockedLeft())), 'warn');
    const uid = api.uid(); if (!uid) return toast(t('notLogged'), 'err');
    const job = S.job = { type: 'scan', phase: 'followers', f: 0, g: 0, non: 0, started: Date.now(), paused: false, cancelled: false, wait: null, controller: new AbortController() };
    S.historyEpoch++; S.lostLog = []; S.hist = []; S.leftLog = leftRead(uid);
    S.view = 'results'; S.scan = null; S.me = null; S.selected.clear(); S.search = ''; derive(); renderAll();
    const guard = () => { if (job.cancelled) throw CANCEL; if (api.uid() !== uid) throw CHANGED; };
    const cfg = S.cfg; let pages = 0;
    const fetchRetry = async (kind, cursor, size) => {
      for (let attempt = 0; ; attempt++) {
        guard(); await whilePaused(job);
        try { const page = await api.page(kind, cursor, size, uid); guard(); return page; } catch (e) {
          guard();
          if (e instanceof ApiError && e.kind === 'session') throw SESSION;
          const rate = e instanceof ApiError && e.kind === 'rate';
          const net = e instanceof TypeError || e?.name === 'TimeoutError' || e?.name === 'AbortError';
          if ((rate || net) && attempt < 3) { await wait((rate ? 30000 : 5000) * (attempt + 1), job, 'wCooldown'); continue; }
          console.error(`[Órbita] fallo al pedir ${kind}:`, e); if (rate) setScanBlocked();
          job.soft = rate || net; // corte pasajero: lo leído hasta ahora sirve para continuar
          return null;
        }
      }
    };
    // true = lista completa; false = interrumpida o incoherente (página vacía con cursor, cursor repetido, formato raro)
    const walk = async (kind, expected, onUsers, size = cfg.pageSize, start, onPage) => {
      let cursor = start; const seen = new Set();
      const cap = expected ? Math.ceil(expected / size) * 6 + 200 : 20000;
      for (let p = 0; p < cap; p++) {
        const page = await fetchRetry(kind, cursor, size); if (!page || !Array.isArray(page.users)) return false;
        // Una fila suelta sin ID o nombre válido se descarta; una página entera inválida indica un cambio de formato y anula la lista.
        const users = page.users.map(r => r && norm(r)).filter(validScanUser);
        if (users.length < page.users.length) { console.warn(`[Órbita] ${page.users.length - users.length} filas no válidas en ${kind}`); if (!users.length) return false; }
        onUsers(users); renderStatus();
        const next = page.next_max_id;
        if (next == null || next === '') return page.has_more !== true;
        if (page.has_more === false || !users.length || seen.has(String(next))) return false;
        seen.add(String(next)); cursor = next; onPage?.(next);
        await wait(jitter(cfg.scanDelay, 0.6), job, null);
        if (++pages % cfg.scanPauseEvery === 0) await wait(jitter(cfg.scanPause, 0.3), job, 'wSafety');
      }
      return false;
    };
    // Punto de control: se guarda cada 8 páginas y al interrumpirse.
    const fMap = new Map(), gMap = new Map(), fNames = new Set(); let ck = null, partAt = Date.now(), okG = false;
    const flush = () => {
      if (!ck || !fMap.size) return Promise.resolve();
      const part = { uid, at: partAt, ...ck, me: S.me, pct: Math.floor(scanPct(job)), followers: [...fMap.values()], following: [...gMap.values()] };
      S.part = { at: part.at, pct: part.pct };
      return idb.setPart(uid, part).catch(() => { S.part = null; });
    };
    const dropPart = () => { ck = null; S.part = null; return idb.setPart(uid, null).catch(() => {}); };
    const fail = (key, kind = 'err') => { S.job = null; S.view = 'home'; renderAll(); toast(t(key), kind); };
    try {
      let part = resume ? await idb.getPart(uid).catch(() => null) : null; if (!partOk(part, uid)) part = null;
      const history = await idb.read(uid).catch(() => null);
      guard();
      if (!history) toast(t('historyUnavailable'), 'warn');
      if (history?.scan?.uid === uid) S.cached = { at: history.scan.at };
      const me = await api.me(uid); guard();
      S.me = me ? { id: uid, ...me } : { id: uid };
      renderAll();
      // Margen entre lo escaneado y el contador del perfil (Instagram nunca cuadra al milímetro): 2 %, o 6 % si el contador viene abreviado. En cuentas pequeñas el margen se reduce para no dar por bueno «0 de 3».
      const short = (have, want) => { if (!Number.isSafeInteger(want) || want < 0) return true; const tol = Math.max(Math.ceil(want * (S.me.approx ? 0.06 : 0.02)), want >= 30 ? 3 : want >= 10 ? 1 : 0); return Math.abs(have - want) > tol; };
      const addF = rows => { const add = []; for (const u of rows) if (!fMap.has(u.id)) { fMap.set(u.id, u); fNames.add(lower(u.username)); add.push(u); } job.f = fMap.size; liveSats('fans', add); };
      if (part) { partAt = part.at; addF(part.followers.filter(validScanUser)); }
      if (!part || part.phase === 'followers') {
        let n = 0; if (part) ck = { phase: 'followers', cursor: part.cursor };
        const okF = await walk('followers', S.me.followers, addF, cfg.pageSize, part?.cursor, next => { ck = { phase: 'followers', cursor: next }; if (++n % 8 === 0) flush(); });
        guard();
        if (!okF) { if (job.soft) await flush(); else await dropPart(); return fail('scanFailF'); }
      }
      job.phase = 'following'; ck = { phase: 'following' };
      const addG = rows => { const non = [], mut = []; for (const u of rows) if (!gMap.has(u.id)) { gMap.set(u.id, u); if (!fMap.has(u.id) && !fNames.has(lower(u.username))) { job.non++; non.push(u); } else mut.push(u); } job.g = gMap.size; liveSats('mutual', mut); liveSats('non', non); };
      if (part) addG(part.following.filter(validScanUser));
      await flush(); guard();
      // Instagram reordena «seguidos» entre una petición y la siguiente: una sola pasada trae repetidos y deja huecos (comprobado en la web real).
      // Se repite con páginas grandes, uniendo resultados, hasta cuadrar con el perfil o hasta que una pasada casi no aporte cuentas nuevas.
      for (let pass = 1; pass <= 4; pass++) {
        const before = gMap.size; job.pass = pass;
        const ok = await walk('following', S.me.following, addG, Math.max(cfg.pageSize, 200)); guard();
        okG = okG || ok;
        if (!ok || !short(gMap.size, S.me.following) || (pass > 1 && gMap.size - before <= Math.max(2, before * 0.005))) break;
        if (pass < 4) await wait(jitter(cfg.scanPause, 0.3), job, 'wSafety');
      }
      if (!okG && !gMap.size) { await flush(); return fail('scanFailG'); }
      if (okG) await dropPart(); else await flush();
      const followers = [...fMap.values()], following = [...gMap.values()];
      const sc = { uid, at: Date.now(), me: S.me, followers, following, complete: okG, reliable: true, why: null, followingShort: short(following.length, S.me.following), gained: null, prevAt: null, missing: 0 };
      if (S.me.followers == null) { sc.reliable = false; sc.why = 'nocounts'; } else if (short(followers.length, S.me.followers)) { sc.reliable = false; sc.why = 'short'; }
      let lostLog = Array.isArray(history?.lost) ? history.lost : [], newLost = 0;
      const prev = history?.scan || (DEMO ? demo.prev(followers) : null); let hist = history?.hist || [];
      if (!hist.length) hist = DEMO ? demo.hist() : prev ? [{ at: prev.at, f: prev.followers.length, g: prev.following?.length ?? null }] : [];
      guard();
      if (okG && sc.reliable) {
        const cur = new Set(followers.map(u => u.id));
        const gone = prev?.followers ? prev.followers.filter(u => !cur.has(u.id)) : [];
        if (prev?.followers && gone.length > Math.max(20, prev.followers.length * 0.1)) { sc.reliable = false; sc.why = 'mass'; sc.missing = gone.length; } // pérdida masiva: casi seguro una lista truncada
        else {
          if (prev?.followers) {
            const before = new Set(prev.followers.map(u => u.id)), known = new Set(lostLog.map(u => u.id)), fresh = [];
            for (const u of gone) if (!known.has(u.id)) fresh.push({ ...u, at: sc.at });
            newLost = fresh.length; lostLog = [...fresh, ...lostLog];
            sc.gained = followers.filter(u => !before.has(u.id)).map(u => u.id); sc.prevAt = prev.at;
          }
          lostLog = lostLog.filter(u => !cur.has(u.id)).slice(0, 5000);
          const exact = S.me.followers != null && !S.me.approx;
          hist = [...hist, { at: sc.at, f: exact ? S.me.followers : followers.length, g: exact ? S.me.following : following.length }].slice(-400);
          if (history) {
            let saved;
            try { saved = await idb.save(uid, history.rev, sc, lostLog, hist, () => !job.cancelled && api.uid() === uid, job.controller.signal); }
            catch { guard(); toast(t('storeFail'), 'err'); }
            guard();
            if (saved === false) {
              S.cached = null;
              return fail('historyChanged', 'warn');
            }
            if (saved) S.cached = { at: sc.at };
          }
        }
      }
      guard();
      S.scan = sc; S.lostLog = lostLog; S.hist = hist; S.job = null; S.tab = 'sum'; S.initial = null; derive(); upgradeWhite(); renderAll();
      if (!visible) toast(t('scanDone', nf(S.cats.non.filter(u => !isWhite(u)).length)), 'ok');
      if (newLost && !visible) toast(t('scanLost', nf(newLost)), 'warn');
    } catch (e) {
      if (!okG) await flush();
      S.job = null; S.view = 'home'; renderAll();
      if (e === CANCEL) toast(t('scanCancelled')); else if (e === CHANGED) toast(t('accountChanged'), 'warn'); else if (e === SESSION || (e instanceof ApiError && e.kind === 'session')) toast(t('notLogged'), 'err'); else { console.error('[Órbita]', e); toast(String(e?.message || e), 'err'); }
    }
  }

  async function loadCached() {
    if (jobActive() || S.confirming) return;
    const uid = api.uid(); if (!uid) return toast(t('notLogged'), 'err');
    const epoch = ++S.historyEpoch;
    let history;
    try { history = await idb.read(uid); } catch { return toast(t('historyUnavailable'), 'err'); }
    if (epoch !== S.historyEpoch || jobActive() || S.confirming || api.uid() !== uid) return;
    const sc = history.scan;
    if (!sc || sc.uid !== uid || !Array.isArray(sc.followers) || !Array.isArray(sc.following)) {
      S.cached = null; renderAll(); return toast(t('historyChanged'), 'warn');
    }
    const gone = new Set(doneRead(uid, sc.at)); if (gone.size) sc.following = sc.following.filter(u => !gone.has(u.id));
    S.scan = sc; S.me = sc.me || { id: uid }; S.lostLog = Array.isArray(history.lost) ? history.lost : []; S.hist = history.hist; S.leftLog = leftRead(uid);
    S.selected.clear(); S.tab = 'sum'; S.initial = null; S.view = 'results'; derive(); upgradeWhite(); renderAll();
    toast(t('loaded', fmtDate(sc.at)));
  }

  /* cola guardada: las cuentas que faltan sobreviven a recargas, cortes y al límite diario */
  const queueKey = uid => K.queue + ':' + uid;
  const slim = u => ({ id: u.id, username: u.username, full_name: u.full_name, pic: u.pic, priv: !!u.priv, ver: !!u.ver });
  const queueRead = (uid = api.uid()) => { const q = uid && ls.get(queueKey(uid), null); return q && Number.isFinite(q.at) && Date.now() - q.at < QUEUE_TTL && Array.isArray(q.users) ? { skipFollowers: q.skipFollowers !== false, users: q.users.filter(validScanUser) } : null; };
  const queueSave = (uid, users, skipFollowers) => { if (users.length) ls.set(queueKey(uid), { at: Date.now(), skipFollowers, users: users.map(slim) }); else ls.del(queueKey(uid)); };
  async function resumeQueue() {
    if (S.confirming || jobActive()) return;
    const uid = api.uid(), q = queueRead(uid); if (!q?.users.length) { ls.del(queueKey(uid)); return renderAll(); }
    if (S.scan?.uid !== uid) await loadCached();
    if (!jobActive() && !S.confirming) askUnfollow(q.users, { uid, skipFollowers: q.skipFollowers });
  }

  /* registro de las cuentas que has dejado de seguir con Órbita */
  const leftKey = uid => K.left + ':' + uid;
  const leftRead = uid => { const a = ls.get(leftKey(uid), []); return Array.isArray(a) ? a.filter(u => validScanUser(u) && Number.isFinite(u.at)) : []; };
  const leftAdd = (uid, u) => { S.leftLog = [{ ...slim(u), at: Date.now() }, ...leftRead(uid).filter(x => x.id !== u.id)].slice(0, 1000); ls.set(leftKey(uid), S.leftLog); };

  function startUnfollow() {
    if (S.confirming || jobActive()) return;
    const uid = api.uid();
    if (!S.scan || uid !== S.scan.uid) return toast(t('accountChanged'), 'warn');
    askUnfollow(unfollowable(), { uid, skipFollowers: S.tab === 'non' });
  }
  async function askUnfollow(all, opt) {
    if (S.confirming || jobActive() || !all.length) return;
    const fromNon = opt.skipFollowers;
    if (blockedLeft()) return toast(t('blocked', fmtDur(blockedLeft())), 'warn');
    const room = S.cfg.maxPerDay - dailyCount();
    if (room <= 0) return toast(t('limitHit', S.cfg.maxPerDay), 'warn');
    const list = all.slice(0, room);
    const theyFollow = list.filter(u => S.idx.fIds.has(u.id)).length;
    const notes = [h('div', { class: 'names' }, list.map(u => '@' + u.username).join(', '))];
    if (!fromNon && theyFollow) notes.push(h('b', null, t('cFollowers', nf(theyFollow))));
    if (fromNon) notes.push(t('cPrecheck'));
    if (list.length < all.length) notes.push(t('cLimit', list.length, all.length));
    if (S.scan && !S.scan.reliable) notes.push(t('cUnreliable'));
    S.confirming = true; let ok = false;
    try { ok = await confirmDlg(t('cTitle', nf(list.length)), t('cBody', fmtDur(estUnfollow(list.length))), { danger: true, ok: t('unfollowN', list.length), notes }); } finally { S.confirming = false; }
    if (ok && !jobActive()) runUnfollow(list, { ...opt, rest: all.slice(room) });
  }
  // Cuentas que ya no sigues desde el último escaneo. El escaneo guardado no se modifica; esta lista se le aplica al cargarlo,
  // para que quien ya dejaste de seguir no vuelva a aparecer. Se descarta sola en cuanto hay un escaneo nuevo.
  const doneKey = uid => K.done + ':' + uid;
  const doneRead = (uid, at) => { const d = ls.get(doneKey(uid), null); return d && d.at === at && Array.isArray(d.ids) ? d.ids.filter(x => typeof x === 'string') : []; };
  const dropFollowing = u => { if (!S.scan) return; S.scan.following = S.scan.following.filter(x => x.id !== u.id); ls.set(doneKey(S.scan.uid), { at: S.scan.at, ids: [...new Set([...doneRead(S.scan.uid, S.scan.at), u.id])] }); };
  async function runUnfollow(list, opt) {
    const job = S.job = { type: 'unfollow', uid: opt.uid, opt, list, filter: null, total: list.length, done: 0, ok: 0, fail: 0, skip: 0, log: [], paused: false, cancelled: false, wait: null, reason: null, finished: false, exit: false };
    S.view = 'queue'; renderAll();
    const body = async () => {
      let streak = 0, sent = 0, miss = 0;
      const persist = () => queueSave(job.uid, [...list.slice(job.done), ...(opt.rest || [])], opt.skipFollowers);
      persist();
      for (let i = 0; i < list.length; i++) {
        await whilePaused(job);
        const u = list[i];
        const record = (status, detail) => { job.done++; job[status]++; const e = { user: u, status, detail, n: job.done }; job.log.push(e); persist(); addLog(e); queueSat(e); renderStatus(); };
        // Todo se vuelve a comprobar justo antes de cada envío: cuenta activa, bloqueo, límite, lista blanca y relación.
        if (api.uid() !== job.uid) { job.reason = 'account'; return; }
        if (blockedLeft()) { job.reason = 'blocked'; return; }
        if (dailyCount() >= S.cfg.maxPerDay) { job.reason = 'limit'; return; }
        setWhitelist(readWhite(), false);
        if (isWhite(u)) { record('skip', t('skWhite')); continue; }
        {
          let s = null, skip = null;
          const check = async () => { try { return await api.show(u, opt.skipFollowers); } catch (e) { if (e instanceof ApiError) throw e; await wait(5000, job, 'wNet'); await whilePaused(job); return api.show(u, opt.skipFollowers); } }; // un tropiezo de red se reintenta una vez
          try { s = await check(); if (s.unknown) { s = null; skip = t('skUnknown'); } } catch (e) {
            if (e === CANCEL) throw e;
            const kind = e instanceof ApiError ? e.kind : 'net';
            if (kind === 'session') { job.reason = 'session'; return; }
            if (kind === 'rate') { setBlocked(); job.reason = 'blocked'; return; }
            console.warn('[Órbita] comprobación previa fallida:', e?.message || e);
            if (++miss >= 2) { job.reason = 'noverify'; return; } // dos comprobaciones fallidas seguidas: nunca se envía un unfollow sin verificar
            skip = t('skUnknown');
          }
          if (s) miss = 0;
          if (job.cancelled) throw CANCEL;
          if (s && !s.following && !s.requested) { dropFollowing(u); S.selected.delete(u.id); skip = t('skNotFollowing'); }
          else if (s && s.followedBy && opt.skipFollowers) { if (S.scan && !S.idx.fIds.has(u.id)) S.scan.followers.push(u); S.selected.delete(u.id); skip = t('skFollows'); }
          if (skip) { record('skip', skip); if (i < list.length - 1) await wait(jitter(900, 0.5), job, null); continue; }
        }
        // La comprobación tarda: justo antes de enviar se respetan la pausa, la lista blanca y el límite, y el cupo se reserva antes del POST.
        await whilePaused(job);
        if (api.uid() !== job.uid) { job.reason = 'account'; return; }
        setWhitelist(readWhite(), false);
        if (isWhite(u)) { record('skip', t('skWhite')); continue; }
        if (dailyCount() >= S.cfg.maxPerDay) { job.reason = 'limit'; return; }
        const slot = bumpDaily(); if (!slot) { job.reason = 'storage'; return; }
        let res;
        try { res = await api.unfollow(u, () => job.cancelled || api.uid() !== job.uid); } catch (e) { console.error('[Órbita]', e); res = { outcome: 'failed', sent: true, detail: String(e?.message || e) }; }
        if (res.sent) sent++; else refundDaily(slot); // no llegó a enviarse: se devuelve exactamente el cupo reservado
        if (res.outcome === 'aborted') { if (job.cancelled) throw CANCEL; job.reason = 'account'; return; }
        const ok = res.outcome === 'unfollowed';
        if (ok) { streak = 0; S.selected.delete(u.id); dropFollowing(u); leftAdd(job.uid, u); } else { streak++; console.warn(`[Órbita] unfollow no confirmado (${u.username}): ${res.detail}`); }
        record(ok ? 'ok' : 'fail', res.detail);
        if (res.outcome === 'blocked') { setBlocked(); job.reason = 'blocked'; return; }
        if (res.outcome === 'session') { job.reason = 'session'; return; }
        if (streak >= 3) { job.reason = 'fails'; return; }
        if (i === list.length - 1) return;
        await wait(jitter(S.cfg.unfollowDelay, 0.25), job, 'wNext');
        if (sent % S.cfg.unfollowPauseEvery === 0) await wait(S.cfg.unfollowPause, job, 'wSafety');
      }
    };
    try {
      if (navigator.locks?.request) { // una sola cola entre todas las pestañas
        const got = await navigator.locks.request('iu2-queue', { ifAvailable: true }, async lock => { if (!lock) return false; await body(); return true; });
        if (!got) job.reason = 'busy';
      } else await body();
    } catch (e) { if (e !== CANCEL) console.error('[Órbita]', e); job.reason = 'stopped'; }
    job.finished = true; job.wait = null; derive();
    // La instantánea histórica describe el escaneo. Las bajas actualizan solo la vista actual.
    if (job.exit) { S.job = null; S.view = 'home'; }
    renderAll();
    if (job.reason === 'blocked') toast(t('qBlocked'), 'err'); else if (job.reason === 'limit') toast(t('limitHit', S.cfg.maxPerDay), 'warn');
  }

