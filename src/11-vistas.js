  /* ───────────── vistas ───────────── */
  function renderAll() {
    R = {}; io?.disconnect(); root.lang = S.lang; root.dataset.th = S.theme;
    const view = S.view === 'home' ? homeView() : S.view === 'queue' && S.job ? queueView() : S.job?.type === 'scan' ? scanView() : resultsView();
    app.replaceChildren(topBar(), h('div', { class: 'bar' }, R.bar = h('i')), view);
    if (S.view === 'results' && !S.job) refreshResults();
    renderStatus(); keepAwake(); holdFocus();
  }
  // Al redibujar se pierde el foco; se devuelve al panel para que los atajos sigan funcionando.
  function holdFocus() { if (visible && !layer.lastChild && !shadow.activeElement) app.focus({ preventScroll: true }); }
  async function goHome() {
    if (jobActive()) {
      if (!(await confirmDlg(t('leaveQ'), t('leaveD'), { danger: true, ok: t('stop') }))) return;
      if (jobActive()) { cancelJob(S.job); S.job.exit = true; return; }
    }
    S.job = null; S.view = 'home'; renderAll();
  }
  // Contadores de la cabecera: los del perfil en el momento del escaneo, descontando a quienes has dejado de seguir desde entonces.
  const meText = () => { const gone = S.scan && S.scan.uid === S.me.id ? doneRead(S.scan.uid, S.scan.at).length : 0; return `${nf(S.me.followers)} ${t('followers')} · ${nf(Math.max(0, S.me.following - gone))} ${t('following')}`; };
  function themeButton() {
    const b = btn('sq ghost', '', () => { S.theme = S.theme === 'light' ? 'dark' : 'light'; ls.set(K.theme, S.theme); root.dataset.th = S.theme; paint(); }, 'sun');
    const paint = () => { const light = S.theme === 'light', label = t(light ? 'themeD' : 'themeL'); b.replaceChildren(icon(light ? 'moon' : 'sun')); b.title = label; b.setAttribute('aria-label', label); };
    paint(); return b;
  }
  function topBar() {
    const me = S.me && S.view !== 'home';
    const results = S.view === 'results' && !S.job;
    let timer;
    return h('header', { class: 'top' },
      h('button', { class: 'brand', onclick: goHome, title: `${APP} · ${t('home')}`, 'aria-label': `${APP} · ${t('home')}` }, h('i', { class: 'logo' }, logo()), h('span', null, APP)),
      DEMO && h('span', { class: 'chip acc' }, t('demo')),
      h('div', { class: 'me grow' }, me && S.me.username && h('b', null, '@' + S.me.username), me && S.me.followers != null && (R.meNum = h('span', { class: 'num' }, meText()))),
      results && h('div', { class: 'searchbox' }, icon('search'), R.search = h('input', { type: 'search', placeholder: t('search'), value: S.search, 'aria-label': t('search'), oninput: e => { clearTimeout(timer); const v = e.target.value; timer = setTimeout(() => { S.search = v; if (S.tab === 'sum') { S.tab = 'non'; renderSide(); } renderList(); renderToolbar(); renderAction(); }, 110); } })),
      btn('ghost', S.lang.toUpperCase(), () => { S.lang = S.lang === 'es' ? 'en' : 'es'; ls.set(K.lang, S.lang); renderAll(); }, null, { title: t('lang'), 'aria-label': t('lang') }),
      themeButton(),
      btn('sq ghost', '', openHelp, 'keys', { title: t('help'), 'aria-label': t('help'), class: 'btn sq ghost keysb' }),
      btn('sq', '', openSettings, 'sliders', { title: t('settings'), 'aria-label': t('settings') }),
      btn('sq ghost', '', hide, 'x', { title: t('close'), 'aria-label': t('close') }));
  }
  // Avisos de trabajo a medias: cola guardada y escaneo interrumpido.
  function pendingBanners() {
    const q = queueRead(), out = [];
    if (q?.users.length) out.push(h('div', { class: 'resume' }, avatars(q.users.slice(0, 4)), h('div', { class: 'grow' }, h('b', null, t('savedQ', nf(q.users.length))), h('span', null, t('savedQD'))), btn('ghost', t('savedDrop'), () => { ls.del(queueKey(api.uid())); renderAll(); toast(t('savedDropped')); }), btn('', t('savedGo'), resumeQueue, 'play')));
    return out;
  }
  function homeView() {
    const map = orbitMap(h('span', { class: 'sun' }), [{ k: 'mutual', r: 19, s: 4.4, d: 60, n: 7 }, { k: 'fans', r: 30, s: 3.6, d: 95, n: 9, off: 14 }, { k: 'non', r: 42, s: 4, d: 140, n: 11, off: 31 }], { live: true });
    for (const [k, slots] of [['mutual', [0, 1, 3, 4, 6]], ['fans', [0, 2, 3, 6, 8]], ['non', [0, 1, 4, 5, 8]]]) slots.forEach((i, n) => map.put(k, i, {}, { delay: n * 70 }));
    return h('main', { class: 'home sky' }, h('div', { class: 'hero' },
      h('div', { class: 'heroL' },
        h('h1', null, t('title')), h('p', null, t('desc')),
        h('div', { class: 'cta' }, S.part && btn('pri lg', t('partGo', S.part.pct), () => runScan({ resume: true }), 'play'), btn((S.part ? '' : 'pri ') + 'lg', t('scan'), runScan, 'search'), S.cached && btn('lg', t('loadLast', fmtDate(S.cached.at)), loadCached)),
        S.part && h('p', { class: 'hint' }, t('partT')), pendingBanners()),
      h('div', { class: 'heroR' }, map, h('div', { class: 'legend' }, [['mutual', 'tMutual'], ['fans', 'tFans'], ['non', 'tNon']].map(([k, l]) => h('span', null, h('i', { style: { background: `var(--c-${k})` } }), t(l))))),
      h('ol', { class: 'steps' }, [1, 2, 3].map(i => h('li', null, h('i', { class: 'num' }, String(i)), h('div', null, h('b', null, t('s' + i)), h('span', null, t('s' + i + 'd')))))),
      credit()));
  }
  function scanView() {
    const job = S.job;
    const stat = (label, key, k) => h('div', { class: 'stat', style: { '--rel': `var(--c-${k})` } }, h('span', null, h('i', { class: 'dot' }), label), R[key] = h('b', { class: 'num' }, '0'));
    const center = ring('ring', R.big = h('b', { class: 'num', role: 'progressbar', 'aria-label': t('scanning'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, '0%'));
    R.scanMap = orbitMap(center, [{ k: 'mutual', r: 21, s: 7, d: 70, n: 10 }, { k: 'fans', r: 32, s: 6.6, d: 110, n: 15, off: 9 }, { k: 'non', r: 43.5, s: 7, d: 160, n: 19, off: 4 }], { live: true });
    return h('main', { class: 'scanv sky' }, R.scanMap, h('div', { class: 'scani' },
      R.sub = h('h2', { role: 'status' }, t('phF')),
      R.eta = h('p', { class: 'num' }, t('etaCalc')),
      h('div', { class: 'stats' }, stat(t('loadedF'), 'sF', 'fans'), stat(t('loadedG'), 'sG', 'mutual'), stat(t('foundNon'), 'sN', 'non')),
      h('div', { class: 'rowbtns' },
        R.pause = btn('', t('pause'), () => { job.paused = !job.paused; renderStatus(); }, 'pause'),
        btn('ghost', t('cancel'), () => cancelJob(job), 'x'))));
  }
  const scanPct = job => {
    const F = S.me?.followers, G = S.me?.following;
    if (F != null && G != null && F + G > 0) return Math.min(99, (job.f + job.g) / (F + G) * 100);
    const a = n => 1 - 1 / (1 + n / 150);
    return job.phase === 'followers' ? Math.min(49, 50 * a(job.f)) : Math.min(99, 50 + 50 * a(job.g));
  };
  let pageTitle = null;
  const setTitle = txt => { if (txt) { if (pageTitle === null) pageTitle = document.title; if (document.title !== txt) document.title = txt; } else if (pageTitle !== null) { document.title = pageTitle; pageTitle = null; } };
  function renderStatus() {
    const job = S.job;
    if (R.meNum && S.me?.followers != null) R.meNum.textContent = meText();
    setTitle(job && !job.finished ? (job.type === 'scan' ? Math.floor(scanPct(job)) + '%' : `${job.done}/${job.total}`) + ' · ' + APP : null);
    if (!job) { if (R.bar) R.bar.style.width = '0'; return; }
    const waitTxt = job.paused ? t('paused') : job.wait ? t(job.wait.label, fmtClock(job.wait.left)) : null;
    const setPause = () => { if (R.pause) R.pause.replaceChildren(icon(job.paused ? 'play' : 'pause'), h('span', null, t(job.paused ? 'resume' : 'pause'))); };
    if (job.type === 'scan') {
      const pct = scanPct(job); if (R.bar) R.bar.style.width = pct + '%';
      if (!R.big) return;
      R.big.textContent = Math.floor(pct) + '%'; R.big.setAttribute('aria-valuenow', String(Math.round(pct))); setRing(R.ring, pct);
      R.sub.textContent = waitTxt || (t(job.phase === 'followers' ? 'phF' : 'phG') + (job.pass > 1 ? ' · ' + t('passN', job.pass) : ''));
      const of = (n, total) => total != null ? `${nf(n)} / ${nf(total)}` : nf(n);
      R.sF.textContent = of(job.f, S.me?.followers); R.sG.textContent = of(job.g, S.me?.following); R.sN.textContent = nf(job.non);
      const known = S.me?.followers != null, el = Date.now() - job.started;
      R.eta.textContent = known && pct > 4 && el > 3000 ? t('etaLeft', fmtDur(el * (100 - pct) / pct)) : known ? t('etaCalc') : '';
      setPause();
    } else {
      const pct = job.total ? job.done / job.total * 100 : 0; if (R.bar) R.bar.style.width = (job.finished ? 0 : pct) + '%';
      if (!R.qBig) return;
      R.qBig.textContent = nf(job.done); R.qOf.textContent = '/ ' + nf(job.total); R.qBig.setAttribute('aria-valuenow', String(Math.round(pct))); setRing(R.qRing, pct);
      R.qOk.textContent = nf(job.ok); R.qFail.textContent = nf(job.fail); R.qSkip.textContent = nf(job.skip); R.qPend.textContent = nf(job.total - job.done);
      if (!job.finished) {
        const rem = job.total - job.done;
        R.qSub.textContent = waitTxt || t('nowU', job.list[job.done]?.username ?? '');
        R.qEta.textContent = `${t('etaLeft', fmtDur(estUnfollow(rem) + (job.wait ? job.wait.left : 0)))} · ${t('today')}: ${dailyCount()} / ${S.cfg.maxPerDay}`;
        setPause();
      }
    }
  }
  const REASONS = { blocked: ['qBlocked', 'qBlockedD'], limit: ['qLimit', 'qLimitD'], stopped: ['qStopped', ''], account: ['qAccount', 'qAccountD'], session: ['qSession', 'qSessionD'], fails: ['qFails', 'qFailsD'], noverify: ['qNoverify', 'qNoverifyD'], busy: ['qBusy', 'qBusyD'], storage: ['qStorage', 'qStorageD'] };
  function queueView() {
    const job = S.job, fin = job.finished, why = REASONS[job.reason] || ['qDone', ''];
    // cada contador filtra el registro: pulsa «Pendientes» para ver solo quién falta
    const setFilter = f => { job.filter = job.filter === f ? null : f; if (job.filter) R.qLog.dataset.f = job.filter; else delete R.qLog.dataset.f; for (const b of view.querySelectorAll('.stat')) { const on = b.dataset.f === job.filter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } };
    const stat = (label, key, f) => h('button', { type: 'button', class: 'stat' + (job.filter === f ? ' on' : ''), 'data-f': f, 'aria-pressed': String(job.filter === f), title: t('filterBy', label), onclick: () => setFilter(f) }, h('span', null, label), R[key] = h('b', { class: 'num' }, '0'));
    const failed = job.log.filter(e => e.status === 'fail').map(e => e.user);
    const requeue = (users, after = []) => { const room = Math.max(1, S.cfg.maxPerDay - dailyCount()); runUnfollow(users.slice(0, room), { ...job.opt, rest: [...users.slice(room), ...after] }); };
    const pending = fin ? [...job.list.slice(job.done), ...(job.opt.rest || [])] : [];
    const retryable = fin && !['blocked', 'session', 'account', 'busy', 'storage', 'limit'].includes(job.reason) && S.cfg.maxPerDay > dailyCount();
    R.qLog = h('div', { class: 'qlog' }); if (job.filter) R.qLog.dataset.f = job.filter;
    R.qMap = orbitMap(ring('qRing', [R.qBig = h('b', { class: 'num', role: 'progressbar', 'aria-label': t('qRunning'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, ''), R.qOf = h('span', { class: 'num' }, '')]), [{ k: 'non', r: 40, s: 12, d: 90, n: QSLOTS }], { live: true });
    for (let i = job.done; i < Math.min(job.total, job.done + QSLOTS); i++) R.qMap.put('non', i, job.list[i], { cls: i === job.done && !fin ? ' now' : '', delay: (i - job.done) * 40 });
    const view = h('main', { class: 'queue' }, h('section', { class: 'qhead' },
      h('div', { class: 'qmap' }, R.qMap), h('h2', null, fin ? t(why[0]) : t('qRunning')),
      h('div', { class: 'stats' }, stat(t('ok'), 'qOk', 'ok'), stat(t('failed'), 'qFail', 'fail'), stat(t('skipped'), 'qSkip', 'skip'), stat(t('pending'), 'qPend', 'pend')),
      R.qSub = h('div', { class: 'sub' }, fin && why[1] ? t(why[1], fmtDur(blockedLeft())) : ''), R.qEta = h('div', { class: 'sub num' }, fin ? `${t('today')}: ${dailyCount()} / ${S.cfg.maxPerDay}` : ''),
      !fin && h('div', { class: 'note', style: { margin: '14px 0 0' } }, t('pauseHint', S.cfg.unfollowPauseEvery, fmtDur(S.cfg.unfollowPause))),
      fin && pending.length > 0 && h('div', { class: 'note', style: { margin: '14px 0 0' } }, t('pendHint', nf(pending.length))),
      h('div', { class: 'rowbtns', style: { marginTop: '16px' } }, fin
        ? [btn('pri', t('back'), () => { S.job = null; S.view = S.scan ? 'results' : 'home'; renderAll(); }, 'back'),
          retryable && pending.length > 0 && btn('', t('cont', nf(pending.length)), () => requeue(pending), 'play'),
          retryable && failed.length > 0 && btn('', t('retry', failed.length), () => requeue(failed, pending), 'refresh'),
          pending.length > 0 && btn('ghost', t('copyPend'), () => exportList(pending, 'copy'), 'copy')]
        : [R.pause = btn('', t('pause'), () => { job.paused = !job.paused; renderStatus(); }, 'pause'), btn('ghost', t('stop'), () => { job.cancelled = true; }, 'stop')])), R.qLog);
    job.log.forEach(addLog);
    // al terminar, las cuentas que se quedaron sin procesar aparecen arriba del registro
    for (let i = pending.length - 1; i >= 0; i--) { const u = pending[i]; R.qLog.prepend(h('div', { class: 'log pend' }, avatar(u), h('i', { class: 'dot' }), h('span', null, t('lPend'), ' ', h('a', { href: profileUrl(u), target: '_blank', rel: 'noreferrer noopener' }, '@' + u.username)), h('span', { class: 'i num' }, `${job.done + i + 1}/${job.done + pending.length}`))); }
    return view;
  }
  // En el mapa de la cola giran las siguientes cuentas; la que dejas de seguir sale despedida y entra la siguiente.
  const QSLOTS = 12;
  function queueSat(e) {
    const map = R.qMap, job = S.job; if (!map || !job) return;
    const i = e.n - 1, cur = map.querySelector('.omb.now'); cur?.classList.remove('now'); cur?.classList.add(e.status === 'ok' ? 'away' : 'stay');
    map.nextNow = setTimeout(() => { if (!map.isConnected) return; if (cur) map.put('non', i, job.list[i + QSLOTS] || null); const nx = [...map.querySelectorAll('.oms')].find(s => s.style.getPropertyValue('--a') === 360 / QSLOTS * ((i + 1) % QSLOTS) + 'deg')?.querySelector('.omb'); if (nx && !job.finished) nx.classList.add('now'); }, calm() ? 0 : 650 * (DEMO ? 0.4 : 1));
  }
  function addLog(e) {
    if (!R.qLog) return;
    const label = e.status === 'ok' ? t('lOk') : e.status === 'fail' ? t('lFail') : t('lSkip');
    R.qLog.prepend(h('div', { class: 'log ' + e.status, title: e.status === 'fail' ? e.detail : '' }, avatar(e.user), h('i', { class: 'dot' }),
      h('span', null, label, ' ', h('a', { href: profileUrl(e.user), target: '_blank', rel: 'noreferrer noopener' }, '@' + e.user.username), e.status === 'skip' && ` · ${e.detail}`),
      h('span', { class: 'i num' }, `${e.n}/${S.job.total}`)));
  }

  // Resumen: lo primero que se ve tras un escaneo. El mapa y las filas usan el mismo color para cada relación.
  const spread = (list, n) => { const pics = list.filter(u => okPic(u.pic) && !noPic(u)), src = pics.length >= n ? pics : list; if (src.length <= n) return src; const step = src.length / n; return Array.from({ length: n }, (_, i) => src[Math.floor(i * step)]); };
  function summaryView() {
    const c = S.cats, sc = S.scan, fol = sc.following.length, non = c.non.length, back = fol - non, pct = fol ? Math.round(back / fol * 100) : 0, full = sc.complete;
    const lists = { ...c, non: c.non.filter(u => !isWhite(u)) };
    const map = orbitMap(ring('sumRing', [h('b', { class: 'num' }, pct + '%'), h('span', null, t('sumBackL'))]),
      [{ k: 'mutual', r: 21, s: 7.4, d: 90, n: 0, cap: 10 }, { k: 'fans', r: 32, s: 6.8, d: 140, n: 0, cap: 14, off: 9 }, { k: 'non', r: 43.5, s: 7.2, d: 200, n: 0, cap: 18, off: 4 }].map(r => { const show = spread(lists[r.k], r.cap); return { ...r, show, n: Math.max(1, show.length) }; }).map(r => (maps[r.k] = r.show, r)),
      { pick: (k, u) => { setTab(k); S.search = u.username; if (R.search) R.search.value = u.username; refreshResults(); } });
    for (const k of ['mutual', 'fans', 'non']) maps[k].forEach((u, i) => map.put(k, i, u, { delay: i * 35 }));
    const rows = [['non', 'tNon', 'kNon'], full && ['mutual', 'tMutual', 'kMutual'], full && ['fans', 'tFans', 'kFans'], ['white', 'tWhite', 'kWhite'], ['left', 'tLeft', 'kLeft']].filter(Boolean), top = Math.max(1, ...rows.map(([k]) => lists[k].length));
    const view = h('div', { class: 'sum' }, pendingBanners(),
      h('section', { class: 'sys' }, h('figure', null, map, h('figcaption', null, t('sample'))),
        h('div', { class: 'sysx' }, h('h2', null, t('sumHead', nf(back), nf(fol))),
          h('div', { class: 'rels' }, rows.map(([k, l, d]) => h('button', { type: 'button', class: 'rel', style: { '--rel': `var(--c-${k})`, '--w': lists[k].length / top }, onclick: () => setTab(k) }, h('i', { class: 'dot' }), h('span', null, h('b', null, t(l)), h('small', null, t(d))), countUp(h('b', { class: 'num n' }, ''), lists[k].length), h('i', { class: 'barw' })))),
          h('div', { class: 'rowbtns' }, btn('pri lg', t('sumSee'), () => setTab('non'), 'userx', { disabled: !lists.non.length }), btn('lg', t('rescan'), runScan, 'refresh')))),
      h('div', { class: 'low' }, evolution(), changes()));
    const el = R.sumRing; requestAnimationFrame(() => requestAnimationFrame(() => setRing(el, pct)));
    return view;
  }
  const maps = {};
  // Quién ha llegado y quién se ha ido en el último escaneo.
  function changes() {
    const sc = S.scan, first = !sc.prevAt, out = S.lostLog.filter(u => u.at === sc.at), inn = S.cats.gained;
    const line = (list, k, word, none) => list.length
      ? h('button', { type: 'button', class: 'chg', style: { '--rel': `var(--c-${k})` }, onclick: () => setTab(k) }, avatars(list.slice(0, 5)), h('span', null, h('b', null, h('span', { class: 'num' }, nf(list.length)), ' ', word), h('small', null, list.slice(0, 2).map(u => '@' + u.username).join(', ') + (list.length > 2 ? ' ' + t('more', nf(list.length - 2)) : ''))))
      : h('p', null, none);
    return h('section', { class: 'panel' }, h('h3', null, t('chg')), first ? h('p', null, t('chgFirst')) : [line(out, 'lost', t('chgOut'), t('chgNoOut')), line(inn, 'gained', t('chgIn'), t('chgNoIn'))]);
  }
  // Evolución: una sola serie (seguidores), con el valor de cada escaneo al pasar el ratón.
  function evolution() {
    const p = S.hist, box = h('section', { class: 'panel evo' }, h('h3', null, t('evo')));
    if (p.length < 2) { box.append(h('p', null, t('evoNone'))); return box; }
    const t0 = p[0].at, span = Math.max(1, p[p.length - 1].at - t0), vals = p.map(x => x.f), lo = Math.min(...vals), hi = Math.max(...vals), pad = Math.max(2, (hi - lo) * 0.15), y0 = lo - pad, yr = hi + pad - y0;
    const X = x => (x.at - t0) / span * 100, Y = x => (1 - (x.f - y0) / yr) * 100, d = p.map((x, i) => (i ? 'L' : 'M') + X(x).toFixed(2) + ' ' + Y(x).toFixed(2)).join(''), last = p[p.length - 1], diff = last.f - p[0].f;
    const svg = svgEl('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', role: 'img', 'aria-label': `${t('evo')}: ${nf(p[0].f)}, ${nf(last.f)}` });
    svg.append(svgEl('path', { d: d + 'L100 100L0 100Z', class: 'ea' }), svgEl('path', { d, class: 'el' }));
    const mark = h('i', { class: 'mk' }), tip = h('div', { class: 'tip num' });
    const at = x => { mark.style.left = tip.style.left = X(x) + '%'; mark.style.top = Y(x) + '%'; tip.replaceChildren(h('b', null, nf(x.f)), ' ' + fmtDate(x.at)); tip.style.transform = `translateX(-${X(x)}%)`; };
    const plot = h('div', { class: 'plot', onpointermove: e => { const r = plot.getBoundingClientRect(), q = (e.clientX - r.left) / r.width * 100; at(p.reduce((a, b) => (Math.abs(X(b) - q) < Math.abs(X(a) - q) ? b : a))); }, onpointerleave: () => at(last) }, svg, mark, tip); at(last);
    box.append(h('p', null, diff ? t(diff > 0 ? 'evoUp' : 'evoDown', nf(Math.abs(diff))) : t('evoSame')), plot);
    return box;
  }
  function resultsView() {
    return R.main = h('main', { class: 'results' }, R.side = h('aside', { class: 'side' }),
      h('section', { class: 'main' }, h('div', null, R.toolbar = h('div', { class: 'toolbar' }), R.abc = h('div', { class: 'abc', role: 'group', 'aria-label': t('initials'), hidden: true })), R.list = h('div', { class: 'list' }), R.action = h('div', { class: 'action' })));
  }
  function refreshResults(keep) { renderSide(); renderList(keep); renderToolbar(); renderAction(); }
  function setTab(id) { if (S.tab === id) return; S.tab = id; S.initial = null; S.selected.clear(); lastId = null; refreshResults(); holdFocus(); }
  const toggleAll = () => { const all = V.length > 0 && V.every(u => S.selected.has(u.id)); for (const u of V) all ? S.selected.delete(u.id) : S.selected.add(u.id); syncChecks(); updateSel(); };
  // Barra de iniciales: solo las que existen en la lista actual, con símbolos y números al principio.
  function renderAbc() {
    if (!R.abc) return;
    const left = R.abc.scrollLeft; R.abc.hidden = INI.length < 2; if (R.abc.hidden) return;
    const chip = (g, label, n) => h('button', { type: 'button', class: S.initial === g ? 'on' : '', 'data-g': g, 'aria-pressed': String(S.initial === g), title: `${g ? groupLabel(g) : label} · ${t('nAccounts', nf(n))}`, onclick: () => { S.initial = g; lastId = null; renderList(); updateSel(); } }, label);
    R.abc.replaceChildren(chip(null, t('allIni'), TOTAL), ...INI.map(([g, n]) => chip(g, g, n)));
    R.abc.scrollLeft = left;
  }
  function renderSide() {
    if (!R.side) return;
    const c = S.cats, f = S.filters, sc = S.scan; R.main?.style.setProperty('--rel', `var(--c-${S.tab})`);
    const count = id => id === 'non' ? c.non.filter(u => !isWhite(u)).length : (c[id] || []).length;
    const chk = (key, label) => h('label', null, h('input', { type: 'checkbox', checked: f[key], onchange: e => { f[key] = e.target.checked; savePrefs(); S.selected.clear(); renderList(); renderToolbar(); renderAction(); } }), label);
    const quick = (label, test) => btn('sm', label, () => { for (const u of V) if (test(u)) S.selected.add(u.id); syncChecks(); updateSel(); });
    const invert = btn('sm', t('invert'), () => { for (const u of V) S.selected.has(u.id) ? S.selected.delete(u.id) : S.selected.add(u.id); syncChecks(); updateSel(); });
    const pickN = n => { S.selected.clear(); for (const u of V.slice(0, n)) S.selected.add(u.id); syncChecks(); updateSel(); }, room = Math.max(0, S.cfg.maxPerDay - dailyCount());
    const wide = !window.matchMedia('(max-width:860px)').matches;
    R.side.replaceChildren(
      h('div', null, h('h4', null, t('lists')), h('nav', { class: 'nav', 'aria-label': t('lists') }, TABS.map(([id, key]) => h('button', { type: 'button', class: 'tab' + (S.tab === id ? ' on' : '') + (id === 'lost' && c.lost.length ? ' hot' : ''), style: { '--rel': `var(--c-${id})` }, 'aria-current': S.tab === id ? 'page' : null, onclick: () => setTab(id) }, h('i', { class: 'dot' }), h('span', { class: 'grow' }, t(key)), id !== 'sum' && h('span', { class: 'n num' }, nf(count(id))))))),
      h('details', { class: 'opts', open: wide }, h('summary', null, t('options')),
        S.tab !== 'sum' && h('div', null, h('h4', null, t('show')), h('div', { class: 'checks' }, chk('verified', t('fVerified')), chk('private', t('fPrivate')), chk('nopic', t('fNoPic')))),
        S.tab === 'non' && h('div', null, h('h4', null, t('first')), h('div', { class: 'wrapbtns' }, [25, 50, 100].map(n => btn('sm', String(n), () => pickN(n))), room > 0 && btn('sm', t('firstToday', nf(room)), () => pickN(room)))),
        S.tab !== 'sum' && h('div', null, h('h4', null, t('quick')), h('div', { class: 'wrapbtns' }, quick(t('fVerified'), u => u.ver), quick(t('fPrivate'), u => u.priv), quick(t('fNoPic'), noPic), S.tab === 'lost' && quick(t('still'), u => S.idx.gIds.has(u.id)), invert)),
        h('div', { class: 'meta' }, sc && h('span', null, `${t('lastScan')}: ${fmtDate(sc.at)}`), sc && h('span', null, `${t('prevScan')}: ${sc.prevAt ? fmtDate(sc.prevAt) : t('firstScan')}`)),
        h('div', null, btn('', t('rescan'), runScan, 'refresh'))));
  }
  function renderToolbar() {
    if (!R.toolbar) return;
    R.toolbar.hidden = S.tab === 'sum'; if (R.toolbar.hidden) return;
    const list = V, all = list.length > 0 && list.every(u => S.selected.has(u.id));
    const sort = h('select', { 'aria-label': t('sort'), onchange: e => { S.sort = e.target.value; S.initial = null; lastId = null; savePrefs(); renderList(); updateSel(); } }, [['az', 'sortAz'], ['za', 'sortZa'], ['naz', 'sortNaz'], ['nza', 'sortNza'], ['def', 'sortDef']].map(([v, k]) => h('option', { value: v }, t(k))));
    sort.value = S.sort;
    const exp = fmt => () => exportList(V, fmt);
    R.toolbar.replaceChildren(
      h('label', null, h('input', { type: 'checkbox', checked: all, disabled: !list.length, onchange: e => { for (const u of V) e.target.checked ? S.selected.add(u.id) : S.selected.delete(u.id); syncChecks(); updateSel(); } }), t('selAllN', nf(list.length))),
      h('span', { class: 'grow' }), sort,
      btn('sm', t('copy'), exp('copy'), 'copy', { disabled: !list.length }), btn('sm', 'CSV', exp('csv'), 'download', { disabled: !list.length }), btn('sm', 'JSON', exp('json'), 'download', { disabled: !list.length }));
  }
  function renderAction() {
    if (!R.action) return;
    const sel = selectedVisible(), hiddenN = S.selected.size - sel.length;
    R.action.hidden = !S.selected.size; if (!S.selected.size) return;
    const un = unfollowable(), inWhite = S.tab === 'white';
    const partial = S.scan && !S.scan.complete;
    R.action.replaceChildren(...[
      h('b', { class: 'num' }, t('selN', nf(sel.length))), hiddenN > 0 && h('small', null, t('hiddenSel', nf(hiddenN))),
      btn('sm ghost', t('clear'), () => { S.selected.clear(); syncChecks(); updateSel(); }), h('span', { class: 'grow' }),
      btn('', inWhite ? t('rmWhite') : `${t('addWhite')} (${sel.length})`, () => {
        const names = new Set(sel.map(u => lower(u.username))), ids = new Set(sel.map(u => u.id));
        setWhitelist(inWhite ? S.whitelist.filter(u => !ids.has(u.id) && !names.has(lower(u.username))) : [...S.whitelist, ...sel]); S.selected.clear(); refreshResults(true);
      }, 'star', { disabled: !sel.length }),
      !inWhite && btn('bad', `${t('unfollowN', nf(un.length))}${un.length ? ' · ~' + fmtDur(estUnfollow(Math.min(un.length, Math.max(0, S.cfg.maxPerDay - dailyCount())))) : ''}`, startUnfollow, 'userx', { disabled: !un.length || partial, title: partial ? t('wPartial') : '' })].filter(Boolean));
  }
  const updateSel = () => { renderToolbar(); renderAction(); syncGroups(); };
  // Casilla de cada inicial: marca o desmarca todo su grupo, también las cuentas que aún no se han dibujado.
  const toggleGroup = (g, on) => { for (const u of V) if (GRP.get(u.id) === g) on ? S.selected.add(u.id) : S.selected.delete(u.id); syncChecks(); updateSel(); };
  function syncGroups() {
    const total = new Map(INI), sel = new Map(); for (const id of S.selected) { const g = GRP.get(id); if (g) sel.set(g, (sel.get(g) || 0) + 1); }
    for (const el of R.list?.querySelectorAll('.ghd') || []) {
      const g = el.dataset.g, n = sel.get(g) || 0, all = total.get(g), cb = el.querySelector('input');
      cb.checked = n === all; cb.indeterminate = n > 0 && n < all; el.querySelector('small').textContent = n && n < all ? t('grpPart', nf(n), nf(all)) : nf(all);
    }
    for (const el of R.abc?.querySelectorAll('[data-g]') || []) el.classList.toggle('some', sel.has(el.dataset.g));
  }
  const syncChecks = () => { for (const cb of R.list?.querySelectorAll('input.cb') || []) cb.checked = S.selected.has(cb.dataset.id); };

  function avatar(u) {
    let hash = 0; for (const ch of u.username) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const box = h('span', { class: 'av' }, h('span', { class: 'ini', style: { background: `hsl(${hash % 360} 38% 30%)` } }, (/[a-z0-9]/i.exec(u.username)?.[0] || '?').toUpperCase()));
    if (okPic(u.pic)) { const img = h('img', { alt: '', loading: 'lazy', decoding: 'async' }); img.onerror = () => img.remove(); img.src = u.pic; box.append(img); } // solo fotos del CDN de Instagram
    return box;
  }
  function row(u) {
    const white = isWhite(u), tags = [];
    if (S.tab === 'left') tags.push(h('span', { class: 'chip', title: fmtDate(u.at) }, fmtAgo(u.at)));
    if (S.tab === 'lost') { tags.push(h('span', { class: 'chip', title: fmtDate(u.at) }, fmtAgo(u.at))); if (S.idx.gIds.has(u.id)) tags.push(h('span', { class: 'chip acc' }, t('stillFollow'))); }
    if (u.priv) tags.push(h('span', { class: 'chip' }, t('private')));
    if (white && S.tab !== 'white') tags.push(h('span', { class: 'chip ok' }, t('protected')));
    return h('label', { class: 'row' },
      h('input', { type: 'checkbox', class: 'cb', checked: S.selected.has(u.id), 'data-id': u.id, 'aria-label': t('selUser', u.username), onclick: e => {
        const on = e.target.checked, i = V.findIndex(x => x.id === u.id), j = lastId == null ? -1 : V.findIndex(x => x.id === lastId);
        if (e.shiftKey && i >= 0 && j >= 0) { for (let k = Math.min(i, j); k <= Math.max(i, j); k++) on ? S.selected.add(V[k].id) : S.selected.delete(V[k].id); syncChecks(); } else on ? S.selected.add(u.id) : S.selected.delete(u.id);
        lastId = u.id; updateSel();
      } }),
      avatar(u),
      h('span', { class: 'who' }, h('a', { class: 'uname', href: profileUrl(u), target: '_blank', rel: 'noreferrer noopener' }, u.username, u.ver && h('i', { class: 'vb', title: t('verified') }, icon('check'))), h('span', { class: 'fname' }, u.full_name || ' ')),
      h('span', { class: 'tags' }, tags),
      h('button', { type: 'button', class: 'starb' + (white ? ' on' : ''), title: t(white ? 'whiteRm1' : 'whiteAdd1'), 'aria-label': t(white ? 'whiteRm1' : 'whiteAdd1') + ' @' + u.username, 'aria-pressed': String(white), onclick: e => { e.preventDefault(); setWhitelist(white ? S.whitelist.filter(x => x.id !== u.id && lower(x.username) !== lower(u.username)) : [...S.whitelist, u]); S.selected.delete(u.id); refreshResults(true); } }, icon('star')));
  }
  function renderList(keep) {
    const box = R.list; V = currentList(); if (!box) return;
    renderAbc();
    const top = keep ? box.scrollTop : 0, target = keep ? shown : CHUNK;
    io?.disconnect(); shown = 0; if (!keep) lastId = null;
    const sc = S.scan, notes = [];
    if (sc && !sc.complete) notes.push(h('div', { class: 'note warn' }, t('wPartial'), S.part && h('div', { style: { marginTop: '10px' } }, btn('sm', t('partGo', S.part.pct), () => runScan({ resume: true }), 'play'))));
    if (sc && !sc.reliable) notes.push(h('div', { class: 'note warn' }, sc.why === 'mass' ? t('wMass', nf(sc.missing)) : sc.why === 'nocounts' ? t('wNoCounts') : t('wShort', nf(sc.followers.length), nf(sc.me?.followers ?? 0))));
    if (sc && sc.complete && sc.followingShort && (S.tab === 'fans' || S.tab === 'mutual')) notes.push(h('div', { class: 'note' }, t('wFollowingShort', nf(sc.following.length), nf(sc.me?.following ?? 0))));
    if (sc && Date.now() - sc.at > STALE_SCAN && S.tab !== 'white') notes.push(h('div', { class: 'note' }, t('wStale', fmtDate(sc.at))));
    if (S.tab === 'lost' && V.length) notes.push(h('div', { class: 'note' }, t('hLost')));
    if (S.tab === 'gained' && V.length && sc?.prevAt) notes.push(h('div', { class: 'note' }, t('hGained', fmtDate(sc.prevAt))));
    if (S.tab === 'sum' && sc) { box.replaceChildren(...notes, summaryView()); box.scrollTop = 0; return; }
    if (!V.length) {
      const first = sc && !sc.prevAt, total = (S.cats[S.tab] || []).length;
      const shortG = sc && !sc.complete && (S.tab === 'fans' || S.tab === 'mutual');
      const key = total ? 'eFilter' : shortG ? 'eShort' : S.tab === 'lost' ? (first ? 'eLostFirst' : 'eLost') : S.tab === 'gained' ? (first ? 'eGainedFirst' : 'eGained') : { non: 'eNon', fans: 'eFans', mutual: 'eMutual', white: 'eWhite', left: 'eLeft' }[S.tab];
      const reset = () => { S.search = ''; S.initial = null; S.filters = { verified: true, private: true, nopic: true }; if (R.search) R.search.value = ''; savePrefs(); refreshResults(); };
      box.replaceChildren(...notes, h('div', { class: 'empty' }, h('div', null, h('div', null, t(key)), key === 'eFilter' && btn('', t('clearFilters'), reset, 'x')))); return;
    }
    const grid = h('div', { class: 'grid' }), sentinel = h('div', { style: { height: '1px' } });
    // con orden alfabético, cada inicial lleva su cabecera: símbolos, números, A–Z y otros alfabetos
    const grouped = S.sort !== 'def' && !S.initial && INI.length > 1, gCount = new Map(INI); let lastG = null;
    const more = () => {
      const end = Math.min(V.length, shown + CHUNK), frag = document.createDocumentFragment();
      for (; shown < end; shown++) {
        const u = V[shown], g = GRP.get(u.id);
        if (grouped && g !== lastG) { lastG = g; frag.append(h('div', { class: 'ghd', role: 'heading', 'aria-level': '3', 'data-g': g }, h('label', { title: t('grpAll', groupLabel(g)) }, h('input', { type: 'checkbox', 'aria-label': t('grpAll', groupLabel(g)), onchange: e => toggleGroup(g, e.target.checked) }), groupLabel(g), h('small', { class: 'num' }, nf(gCount.get(g)))))); }
        frag.append(row(u));
      }
      grid.append(frag); syncGroups();
    };
    box.replaceChildren(...notes, grid, sentinel);
    do more(); while (shown < Math.min(target, V.length));
    box.scrollTop = top;
    io = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; more(); io.unobserve(sentinel); if (shown < V.length) io.observe(sentinel); }, { root: box, rootMargin: '700px' });
    if (shown < V.length) io.observe(sentinel);
  }

