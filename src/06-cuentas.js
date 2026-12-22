  /* ───────────── usuarios / lista blanca ───────────── */
  // Solo IDs sin pérdida de precisión: un pk numérico por encima de 2^53 podría apuntar a otra cuenta.
  const safeId = r => { for (const v of [r.pk_id, r.strong_id__, r.pk, r.id]) { if (typeof v === 'string' && v.trim()) return v.trim(); if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return String(v); } return ''; };
  const str = v => (typeof v === 'string' ? v : '');
  const norm = r => ({ id: safeId(r), username: str(r.username).trim(), full_name: str(r.full_name), pic: str(r.profile_pic_url ?? r.pic), anon: !!(r.has_anonymous_profile_picture ?? r.anon), priv: !!(r.is_private ?? r.priv), ver: !!(r.is_verified ?? r.ver) });
  const legacy = u => ({ id: u.id, username: u.username, full_name: u.full_name, profile_pic_url: u.pic, is_private: u.priv, is_verified: u.ver, followed_by_viewer: true, follows_viewer: false, requested_by_viewer: false });
  const validName = s => /^[a-z0-9._]{1,30}$/i.test(str(s));
  const validScanUser = u => u && typeof u.id === 'string' && /^[1-9]\d*$/.test(u.id)
    && validName(u.username) && typeof u.pic === 'string' && typeof u.full_name === 'string';
  const profileUrl = u => '/' + encodeURIComponent(u.username) + '/';
  const okPic = p => { try { const u = new URL(p); return u.protocol === 'https:' && /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname); } catch { return false; } };
  const noPic = u => !!u.anon || !u.pic ||NO_PIC_IDS.some(id => u.pic.includes(id));
  const pasted = u => String(u.id).startsWith('pasted_');
  const isWhite = u => S.wIds.has(u.id) || S.wNames.has(lower(u.username));
  const readWhite = () => { const raw = ls.get(K.white, []); return (Array.isArray(raw) ? raw : []).filter(u => u && typeof u === 'object').map(norm).filter(u => validName(u.username)).map(u => (u.id ? u : { ...u, id: 'pasted_' + lower(u.username) })); };
  function setWhitelist(list, persist = true) {
    const byName = new Map(), out = [];
    for (let u of list) {
      if (!u || !validName(u.username)) continue;
      const known = S.byName.get(lower(u.username)); if (pasted(u) && known) u = known; // un nombre pegado adquiere su ID real en cuanto se conoce
      const k = lower(u.username), prev = byName.get(k);
      if (prev) { if (pasted(prev) && !pasted(u)) { out[out.indexOf(prev)] = u; byName.set(k, u); } continue; }
      if (!pasted(u) && out.some(x => x.id === u.id)) continue;
      byName.set(k, u); out.push(u);
    }
    S.whitelist = out; S.wIds = new Set(out.map(u => u.id)); S.wNames = new Set(out.map(u => lower(u.username)));
    const ok = persist ? ls.set(K.white, out.map(legacy)) : true;
    derive();
    if (!ok) toast(t('storeFail'), 'err');
    return ok;
  }
  const upgradeWhite = () => { if (S.whitelist.some(u => pasted(u) && S.byName.has(lower(u.username)))) setWhitelist(S.whitelist); };
  function derive() {
    const sc = S.scan, c = S.cats;
    const fIds = new Set(), fNames = new Set(), gIds = new Set();
    c.white = S.whitelist; c.lost = S.lostLog; c.left = S.leftLog;
    S.byId = new Map(); S.byName = new Map();
    if (sc) {
      for (const u of sc.followers) { fIds.add(u.id); if (u.username) fNames.add(lower(u.username)); }
      for (const u of sc.following) gIds.add(u.id);
      const followsMe = u => fIds.has(u.id) || (!!u.username && fNames.has(lower(u.username)));
      const full = sc.complete;
      c.non = sc.following.filter(u => !followsMe(u));
      c.mutual = full ? sc.following.filter(followsMe) : [];
      c.fans = full ? sc.followers.filter(u => !gIds.has(u.id)) : [];
      const g = new Set(sc.gained || []);
      c.gained = sc.followers.filter(u => g.has(u.id));
      for (const u of sc.followers) { S.byId.set(u.id, u); S.byName.set(lower(u.username), u); }
      for (const u of sc.following) { S.byId.set(u.id, u); S.byName.set(lower(u.username), u); }
    } else c.non = c.mutual = c.fans = c.gained = [];
    for (const u of S.lostLog) if (!S.byId.has(u.id)) S.byId.set(u.id, u);
    for (const u of [...S.whitelist, ...S.leftLog]) if (!S.byId.has(u.id)) S.byId.set(u.id, u);
    S.idx = { fIds, fNames, gIds };
  }
  function currentList() {
    let arr = S.cats[S.tab] || [];
    if (S.tab === 'non') arr = arr.filter(u => !isWhite(u));
    const q = fold(S.search.trim()), f = S.filters, byName = S.sort === 'naz' || S.sort === 'nza';
    arr = arr.filter(u => (f.verified || !u.ver) && (f.private || !u.priv) && (f.nopic || !noPic(u)) && (!q || fold(u.username).includes(q) || fold(u.full_name).includes(q)));
    // clave de orden: usuario, o nombre visible si se ordena por nombre (quien no tiene nombre se ordena por su usuario)
    let dec = arr.map(u => { const k = (byName && fold(u.full_name).trim()) || fold(u.username); return { u, k, g: initialOf(k) }; });
    const counts = new Map(); for (const d of dec) counts.set(d.g, (counts.get(d.g) || 0) + 1);
    INI = [...counts.keys()].sort(cmpGroup).map(g => [g, counts.get(g)]); TOTAL = dec.length;
    if (S.initial && !counts.has(S.initial)) S.initial = null;
    if (S.initial) dec = dec.filter(d => d.g === S.initial);
    if (S.sort !== 'def') { const dir = S.sort.endsWith('za') ? -1 : 1; dec.sort((a, b) => dir * (cmpGroup(a.g, b.g) || coll.compare(a.k, b.k) || coll.compare(a.u.username, b.u.username))); }
    GRP = new Map(dec.map(d => [d.u.id, d.g]));
    return dec.map(d => d.u);
  }
  let INI = [], TOTAL = 0, GRP = new Map(); // iniciales presentes con su recuento, total antes de filtrar por inicial y grupo de cada cuenta
  // Las acciones solo afectan a lo seleccionado que además está a la vista (la búsqueda no esconde destinatarios).
  const selectedVisible = () => { const vis = new Set(V.map(u => u.id)); return [...S.selected].filter(id => vis.has(id)).map(id => S.byId.get(id)).filter(Boolean); };
  const unfollowable = () => S.tab === 'white' ? [] : selectedVisible().filter(u => S.idx.gIds.has(u.id) && !isWhite(u));

