  /* ───────────── ajustes ───────────── */
  function openSettings() {
    const draft = { ...S.cfg }, inputs = {};
    const FIELDS = { gScan: [['scanDelay', 'uS', 1000], ['scanPause', 'uS', 1000], ['scanPauseEvery', 'uPages', 1], ['pageSize', 'uUsers', 1]], gUnf: [['unfollowDelay', 'uS', 1000], ['unfollowPause', 'uS', 1000], ['unfollowPauseEvery', 'uUnf', 1], ['maxPerDay', 'uDay', 1]] };
    const est = h('div', { class: 'note' });
    const presetBtns = {};
    const sync = () => {
      est.textContent = t('est', fmtDur(estUnfollow(50, draft) / SCALE), fmtDur(estUnfollow(100, draft) / SCALE));
      for (const p in PRESETS) { const on = Object.keys(PRESETS[p]).every(k => PRESETS[p][k] === draft[k]); presetBtns[p].classList.toggle('on', on); presetBtns[p].setAttribute('aria-pressed', String(on)); }
    };
    const field = ([k, unit, div]) => h('label', { class: 'field' }, h('span', null, t(k)),
      inputs[k] = h('input', { type: 'number', min: LIMITS[k][0] / div, max: LIMITS[k][1] / div, step: div === 1000 ? 0.1 : 1, value: draft[k] / div, oninput: e => { const v = Number(e.target.value) * div; if (Number.isFinite(v)) { draft[k] = v; clampCfg(draft); sync(); } }, onblur: e => { e.target.value = draft[k] / div; } }),
      h('small', null, t(unit)));
    const applyPreset = p => { Object.assign(draft, PRESETS[p]); for (const g of Object.values(FIELDS)) for (const [k, , div] of g) inputs[k].value = draft[k] / div; sync(); };
    const group = g => h('div', { class: 'sec' }, h('h4', null, t(g)), FIELDS[g].map(field));
    const presets = h('div', { class: 'sec' }, h('h4', null, t('preset')), h('div', { class: 'seg' }, [['safe', 'prSafe'], ['balanced', 'prBalanced'], ['fast', 'prFast']].map(([p, k]) => presetBtns[p] = btn('', t(k), () => applyPreset(p)))), est, h('div', { class: 'note warn' }, t('warn')));

    // lista blanca (se guarda al instante, independiente de Guardar/Cancelar)
    const wlCount = h('b', { class: 'num' }), replace = h('input', { type: 'checkbox' }), ta = h('textarea', { placeholder: t('pastePh'), 'aria-label': t('paste') });
    const refreshWl = () => { wlCount.textContent = t('wlCount', nf(S.whitelist.length)); if (S.view === 'results' && !S.job) refreshResults(true); };
    const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async e => {
      const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
      try {
        if (f.size > 5e6) throw 0;
        const arr = JSON.parse(await f.text()); if (!Array.isArray(arr) || arr.length > 20000) throw 0;
        // de un archivo solo se aceptan nombre e ID; nunca fotos ni enlaces
        const users = arr.filter(u => u && typeof u === 'object' && validName(u.username)).map(u => { const n = norm(u); return { ...n, pic: '', id: /^\d{1,25}$/.test(n.id) ? n.id : 'pasted_' + lower(n.username) }; });
        if (!users.length) throw 0;
        const before = replace.checked ? 0 : S.whitelist.length;
        if (setWhitelist(replace.checked ? users : [...S.whitelist, ...users])) toast(t('wlAdded', nf(Math.max(0, S.whitelist.length - before))), 'ok');
        refreshWl();
      } catch { toast(t('wlBad'), 'err'); }
    } });
    const addPasted = () => {
      const names = [...new Set(ta.value.split(/[\s,;]+/).map(s => s.replace(/^@+/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').trim().toLowerCase()).filter(validName))].filter(n => !S.wNames.has(n));
      if (!names.length) return toast(t('wlNone'), 'warn');
      if (setWhitelist([...S.whitelist, ...names.map(n => S.byName.get(n) || { id: 'pasted_' + n, username: n, full_name: '', pic: '', priv: false, ver: false })])) { ta.value = ''; toast(t('wlAdded', nf(names.length)), 'ok'); }
      refreshWl();
    };
    const wl = h('div', { class: 'sec' }, h('h4', null, t('wlTitle')), wlCount,
      h('div', { class: 'wrapbtns' },
        btn('sm', t('export'), () => S.whitelist.length && download(new Blob([JSON.stringify(S.whitelist.map(legacy), null, 2)], { type: 'application/json' }), `orbita-lista-blanca-${today()}.json`), 'download'),
        btn('sm', t('import'), () => file.click()), file,
        btn('sm ghost', t('wlClear'), async () => { if (S.whitelist.length && await confirmDlg(t('wlClearQ'), t('wlClearD', nf(S.whitelist.length)), { danger: true })) { setWhitelist([]); refreshWl(); } })),
      h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', cursor: 'pointer' } }, replace, t('replace')),
      ta, h('div', null, btn('sm', t('add'), addPasted, 'star')));
    const data = h('div', { class: 'sec' }, h('h4', null, t('data')), h('div', null, btn('sm ghost', t('dataClear'), async () => {
      if (jobActive() || S.confirming) return toast(t('dataBusy'), 'warn');
      const uid = api.uid(); if (!uid) return toast(t('notLogged'), 'err');
      S.confirming = true;
      try {
        if (!(await confirmDlg(t('dataQ'), t('dataD'), { danger: true }))) return;
        if (uid !== api.uid()) return toast(t('accountChanged'), 'warn');
        S.historyEpoch++;
        await idb.clear(uid); ls.del(doneKey(uid));
        S.cached = null; S.part = null; S.lostLog = []; S.hist = []; S.scan = null; S.me = null; S.job = null; S.selected.clear(); S.view = 'home'; derive(); renderAll(); toast(t('dataDone'), 'ok');
      } catch { toast(t('historyDeleteFailed'), 'err'); }
      finally { S.confirming = false; }
    })));
    refreshWl(); sync();
    const about = credit(); about.style.marginTop = '0';
    openModal(t('sTitle'), [presets, group('gScan'), group('gUnf'), wl, data, about], close => [btn('', t('cancel'), () => close(false)), btn('pri', t('save'), () => { S.cfg = clampCfg({ ...draft }); const ok = ls.set(K.cfg, S.cfg); close(true); toast(t(ok ? 'saved' : 'storeFail'), ok ? 'ok' : 'err'); renderAction(); })]);
  }

