  /* ───────────── DOM ───────────── */
  const h = (tag, props, ...kids) => {
    const el = document.createElement(tag);
    for (const k in props || {}) {
      const v = props[k]; if (v == null || v === false) continue;
      if (k === 'ref') R[v] = el;
      else if (k === 'class') el.className = v;
      else if (k === 'style') for (const s in v) s.startsWith('--') ? el.style.setProperty(s, v[s]) : (el.style[s] = v[s]);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && !k.includes('-')) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(3)) if (kid != null && kid !== false) el.append(kid);
    return el;
  };
  const ICONS = {
    x: 'M18 6L6 18M6 6l12 12', sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6', search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
    star: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z', check: 'M20 6L9 17l-5-5', pause: 'M7 4v16M17 4v16', play: 'M6 3l14 9-14 9V3z',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3', copy: 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
    stop: 'M6 6h12v12H6z', back: 'M19 12H5M12 19l-7-7 7-7', refresh: 'M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15',
    sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4', moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z', keys: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
    userx: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM18 8l5 5M23 8l-5 5',
  };
  const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const icon = name => { const s = svgEl('svg', { viewBox: '0 0 24 24', class: 'ic', 'aria-hidden': 'true' }); s.append(svgEl('path', { d: ICONS[name] })); return s; };
  // Marca: la Ó de Órbita. La letra es el planeta y la tilde, su satélite. El nombre se escribe con ella delante.
  const mark = () => { const s = svgEl('svg', { viewBox: '0 0 24 24', class: 'mark', 'aria-hidden': 'true' }); s.append(svgEl('circle', { cx: 11, cy: 14.6, r: 7, class: 'mo' }), svgEl('path', { d: 'M12.6 2.6L17 .2', class: 'ma' })); return s; };
  const wordmark = () => h('span', { class: 'wm', 'aria-hidden': 'true' }, mark(), h('span', null, APP.slice(1)));
  // El mapa: anillos que giran alrededor del centro, uno por tipo de relación, con las cuentas como satélites.
  // Solo usa transformaciones CSS (las mueve la GPU). Es decorativo: las mismas cuentas están en las listas.
  const calm = () => window.matchMedia('(prefers-reduced-motion:reduce)').matches;
  const orbitMap = (center, rings, o = {}) => {
    const t0 = performance.now(), rs = {};
    const el = h('div', { class: 'om' + (o.live ? ' live' : '') });
    for (const r of rings) {
      const box = h('div', { class: 'omr', 'aria-hidden': 'true', style: { '--r': r.r, '--s': r.s, '--d': r.d + 's', '--rel': `var(--c-${r.k})` } }, h('i', { class: 'omt' }));
      rs[r.k] = { ...r, box, sats: [], next: 0 }; el.prepend(box); // el anillo mayor queda debajo
    }
    el.append(h('div', { class: 'omc' }, center));
    el.put = (k, slot, u, extra = {}) => {
      const r = rs[k]; slot %= r.n; r.sats[slot]?.remove(); r.sats[slot] = null; if (!u) return null;
      const dot = h('span', { class: 'omb' + (u.id ? '' : ' plain') + (extra.cls || ''), style: { animationDelay: (extra.delay || 0) + 'ms' }, onclick: u.id && o.pick ? () => o.pick(k, u) : null }, u.id && avatar(u), u.id && !o.live && h('b', null, '@' + u.username));
      const s = h('div', { class: 'oms', style: { '--a': 360 / r.n * slot + (r.off || 0) + 'deg' } }, h('div', { class: 'omi', style: { animationDelay: (t0 - performance.now()).toFixed() + 'ms' } }, dot)); // el retardo negativo mantiene la foto derecha
      r.sats[slot] = s; r.box.append(s); return dot;
    };
    el.feed = (k, users) => { const r = rs[k]; users.slice(0, 5).forEach((u, i) => el.put(k, r.next++, u, { delay: i * 90 })); };
    return el;
  };
  const liveSats = (k, users) => { if (users.length) R.scanMap?.feed(k, users); };
  const avatars = users => h('span', { class: 'avs', 'aria-hidden': 'true' }, users.map(avatar));

  // Anillo de progreso (escaneo y resumen).
  const RING_C = 2 * Math.PI * 52;
  const ring = (key, center) => {
    const s = svgEl('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }), defs = svgEl('defs', {}), lg = svgEl('linearGradient', { id: 'orb-g', x1: 0, y1: 0, x2: 1, y2: 1 });
    lg.append(svgEl('stop', { offset: '0', 'stop-color': 'var(--acc)' }), svgEl('stop', { offset: '1', 'stop-color': 'var(--c-fans)' })); defs.append(lg);
    s.append(defs, svgEl('circle', { cx: 60, cy: 60, r: 52, class: 'rt' }), R[key] = svgEl('circle', { cx: 60, cy: 60, r: 52, class: 'rp', stroke: 'url(#orb-g)', 'stroke-dasharray': RING_C.toFixed(1), 'stroke-dashoffset': RING_C.toFixed(1) }));
    return h('div', { class: 'ring' }, s, h('div', { class: 'ringc' }, center));
  };
  const setRing = (el, pct) => el.setAttribute('stroke-dashoffset', (RING_C * (1 - Math.max(0, Math.min(100, pct)) / 100)).toFixed(1));
  // Los números del resumen suben desde cero.
  const countUp = (el, n) => {
    if (!n || window.matchMedia('(prefers-reduced-motion:reduce)').matches) { el.textContent = nf(n); return el; }
    const t0 = performance.now(), step = now => { const p = Math.min(1, (now - t0) / 700); if (p < 1 && el.isConnected) { el.textContent = nf(Math.round(n * (1 - (1 - p) ** 3))); requestAnimationFrame(step); } else el.textContent = nf(n); };
    el.textContent = '0'; requestAnimationFrame(step); return el;
  };
  const credit = () => h('div', { class: 'credit' }, `${APP} v${VERSION} · ${t('credit')} `, h('b', null, AUTHOR));
  const btn = (cls, label, onclick, ic, extra) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...extra }, ic && icon(ic), label && h('span', null, label));

  const CSS = '{{estilos.css}}';

