  /* ───────────── montaje ───────────── */
  // Tipografía de los títulos: Unbounded (The Unbounded Project Authors, licencia SIL OFL 1.1), recortada a los caracteres que se usan.
  // Va dentro del script y se carga desde memoria: no se pide nada a ningún servidor.
  try { const face = new FontFace('Orbita Display', Uint8Array.from(atob('{{unbounded.woff2}}'), c => c.charCodeAt(0)), { weight: '700' }); document.fonts.add(face); face.load().catch(() => {}); } catch { /* se usa la del sistema */ }
  const host = h('div', { id: 'orbita-host' });
  const shadow = host.attachShadow({ mode: 'open' });
  try { const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); shadow.adoptedStyleSheets = [sheet]; } catch { shadow.append(h('style', null, CSS)); }
  const app = h('div', { class: 'app', hidden: true, tabIndex: -1 }), layer = h('div'), toasts = h('div', { class: 'toasts' });
  const pill = h('button', { class: 'pill', hidden: true, 'aria-label': APP, onclick: () => show() }, wordmark());
  const root = h('div', { class: 'root' }, app, layer, toasts, pill);
  shadow.append(root);
  let R = {}, V = [], shown = 0, lastId = null, io = null, prevOverflow = '', visible = false;
  for (const ev of ['keydown', 'keyup', 'keypress']) host.addEventListener(ev, e => {
    e.stopPropagation();
    if (ev !== 'keydown') return;
    const tag = e.composedPath()[0]?.tagName, modal = layer.lastChild;
    if (e.key === 'Escape' && modal?._close) modal._close(false);
    else if (e.key === 'Tab' && modal) { // el foco no sale del diálogo
      const f = [...modal.querySelectorAll('button,input,select,textarea,a[href]')].filter(el => !el.disabled && el.offsetParent !== null);
      if (!f.length) return;
      const cur = shadow.activeElement, first = f[0], last = f[f.length - 1];
      if (!modal.contains(cur) || (e.shiftKey && cur === first)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    } else if (e.key === '/' && R.search && !modal && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); R.search.focus(); }
    else if (!modal && (tag !== 'INPUT' || e.composedPath()[0].type === 'checkbox') && tag !== 'TEXTAREA' && tag !== 'SELECT') shortcut(e);
  });
  function shortcut(e) {
    if (e.key === '?') { e.preventDefault(); return openHelp(); }
    if (S.view !== 'results' || S.job) return;
    if ((e.ctrlKey || e.metaKey) && lower(e.key) === 'a') { e.preventDefault(); if (S.tab !== 'sum') toggleAll(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[1-9]$/.test(e.key) && TABS[e.key - 1]) { e.preventDefault(); setTab(TABS[e.key - 1][0]); }
    else if (e.key === 'Escape' && S.selected.size) { S.selected.clear(); syncChecks(); updateSel(); }
  }
  function openHelp() {
    const line = (keys, txt) => h('div', { class: 'hk' }, h('span', null, keys.map(k => h('kbd', null, k))), h('span', null, txt));
    openModal(t('help'), [line(['/'], t('hkSearch')), line(['1', '–', String(TABS.length)], t('hkTabs')), line([/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl', 'A'], t('hkAll')), line([t('hkMaj'), t('hkClick')], t('hkShift')), line(['Esc'], t('hkEsc')), line(['?'], t('hkHelp'))], close => [btn('pri', t('dismissOk'), () => close(true))], { small: true });
  }
  function show() { if (visible) return; visible = true; app.hidden = false; pill.hidden = true; root.classList.remove('min'); prevOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden'; holdFocus(); }
  function hide() { if (!visible) return; visible = false; app.hidden = true; pill.hidden = false; root.classList.add('min'); document.documentElement.style.overflow = prevOverflow; }
  window.addEventListener('beforeunload', e => { if (jobActive()) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('storage', e => { // otra pestaña cambió la lista blanca
    if (e.key !== K.white) return;
    setWhitelist(readWhite(), false);
    if (S.view === 'results' && !S.job) refreshResults(true);
  });

  function toast(msg, kind = '') {
    const el = h('div', { class: 'toast ' + kind, role: kind === 'err' ? 'alert' : 'status' }, h('span', null, msg), h('button', { type: 'button', 'aria-label': t('dismiss'), onclick: () => el.remove() }, icon('x')));
    toasts.append(el);
    while (toasts.children.length > 4) toasts.firstChild.remove();
    if (kind !== 'err') setTimeout(() => el.remove(), 5000); // los errores se quedan hasta que se cierran
  }
  function openModal(title, body, foot, o = {}) {
    let done; const p = new Promise(r => (done = r));
    const back = shadow.activeElement;
    const close = v => { wrap.remove(); done(v); if (back && back.isConnected) back.focus(); };
    const wrap = h('div', { class: 'layer', onmousedown: e => { if (e.target === wrap) close(false); } },
      h('div', { class: 'modal' + (o.small ? ' sm' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'mhead' }, h('h3', null, title), btn('ghost sq', '', () => close(false), 'x', { 'aria-label': t('cancel') })),
        h('div', { class: 'mbody' }, body), h('div', { class: 'mfoot' }, foot(close))));
    wrap._close = close; layer.append(wrap);
    wrap.querySelector(o.safeFocus ? '.mfoot .btn' : '.mfoot .btn:last-child')?.focus(); // en avisos de peligro el foco va a Cancelar
    return p;
  }
  const confirmDlg = (title, text, o = {}) => openModal(title, [h('p', null, text), ...(o.notes || []).map(n => h('div', { class: 'note' }, n))],
    close => [btn('', t('cancel'), () => close(false)), btn(o.danger ? 'bad' : 'pri', o.ok || t('yes'), () => close(true))], { small: true, safeFocus: !!o.danger });

