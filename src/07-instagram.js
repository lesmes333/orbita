  /* ───────────── API de Instagram ───────────── */
  const cookie = n => { const p = ('; ' + document.cookie).split('; ' + n + '='); return p.length === 2 ? p.pop().split(';').shift() : null; };
  class ApiError extends Error { constructor(status, msg, kind = 'other') { super(msg); this.name = 'InstagramApiError'; this.status = status; this.kind = kind; } }
  const BLOCK_RX = /feedback_required|checkpoint|challenge_required|action_blocked|please wait|try again|rate limit|spam/i;
  const SESSION_RX = /login_required|not logged|consent_required/i;
  const loginRedirect = res => res.redirected && /\/accounts\/login|\/challenge\//.test(res.url);
  const timeoutSignal = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(FETCH_TIMEOUT) : undefined);
  let wwwClaim = null;
  const claim = () => { if (wwwClaim === null) { try { wwwClaim = sessionStorage.getItem('www-claim-v2') || '0'; } catch { wwwClaim = '0'; } } return wwwClaim; };
  const keepClaim = res => { const c = res.headers.get('x-ig-set-www-claim'); if (c) { wwwClaim = c; try { sessionStorage.setItem('www-claim-v2', c); } catch { /* */ } } };
  const webSession = [0, 0, 0].map(() => Math.random().toString(36).slice(2, 8).padEnd(6, '0')).join(':');
  const headers = (extra = {}) => { const h = { 'X-IG-App-ID': APP_ID, 'X-ASBD-ID': ASBD_ID, 'X-IG-WWW-Claim': claim(), 'X-Web-Session-ID': webSession, 'X-Requested-With': 'XMLHttpRequest', Accept: '*/*', ...extra }; const c = cookie('csrftoken'); if (c) h['X-CSRFToken'] = c; return h; };
  async function apiGet(url) {
    const res = await fetch(url, { credentials: 'same-origin', headers: headers(), signal: timeoutSignal() });
    keepClaim(res);
    const type = res.headers.get('content-type') || '', text = await res.text().catch(() => '');
    let json = null; try { if (/json/i.test(type)) json = JSON.parse(text); } catch { /* */ }
    const msg = json && json.message ? String(json.message) : '';
    const kind = loginRedirect(res) || res.status === 401 || SESSION_RX.test(msg) ? 'session'
      : res.status === 429 || res.status === 403 || BLOCK_RX.test(msg) || (json === null && res.ok) ? 'rate' : 'other';
    const info = `Instagram HTTP ${res.status} (${type || 'sin content-type'}, redirected ${res.redirected}): ${msg || text.slice(0, 160)}`;
    if (!res.ok || json === null || typeof json !== 'object') throw new ApiError(res.status, info, kind);
    if (json.status === 'fail' || (msg && json.status !== 'ok')) throw new ApiError(res.status, info, kind);
    return json;
  }
  let tokens = null;
  const parseTokens = html => { const d = /"DTSGInitialData",\[\],\{"token":"([^"]+)"/.exec(html)?.[1] ?? /"dtsg":\{"token":"([^"]+)"/.exec(html)?.[1]; const l = /"LSD",\[\],\{"token":"([^"]+)"/.exec(html)?.[1]; return d && l ? { fbDtsg: d, lsd: l, revision: /"client_revision":(\d+)/.exec(html)?.[1] } : null; };
  async function getTokens() {
    const uid = cookie('ds_user_id');
    if (tokens && tokens.uid === uid && Date.now() - tokens.at < TOKEN_TTL) return tokens;
    let tk = null;
    try { const r = window.require; if (typeof r === 'function') { const d = r('DTSGInitialData')?.token, l = r('LSD')?.token; if (d && l) tk = { fbDtsg: d, lsd: l, revision: String(r('SiteData')?.client_revision ?? '') || undefined }; } } catch { /* */ }
    if (!tk || tokens) try { tk = parseTokens(await (await fetch('/', { credentials: 'same-origin', signal: timeoutSignal() })).text()) || tk; } catch (e) { console.warn('[Órbita] tokens de sesión no disponibles', e); }
    if (!tk) tk = parseTokens(document.documentElement.innerHTML);
    return (tokens = tk ? { ...tk, uid, at: Date.now() } : null);
  }
  const findFriendship = o => { if (o && typeof o === 'object') { if (o.friendship_status && typeof o.friendship_status === 'object') return o.friendship_status; for (const v of Object.values(o)) { const r = findFriendship(v); if (r !== undefined) return r; } } };
  async function stillFollowing(u) { // último recurso si friendships/show no responde
    const uid = cookie('ds_user_id'); if (!uid) return null;
    try { const j = await apiGet(`/api/v1/friendships/${uid}/following/?count=50&query=${encodeURIComponent(u.username)}&search_surface=follow_list_page`); if (!Array.isArray(j.users)) return null; return j.users.some(r => { const x = norm(r); return x.id === u.id || lower(x.username) === lower(u.username); }); } catch (e) { console.warn('[Órbita] no se pudo verificar', e); return null; }
  }
  // Contadores a partir de la descripción del perfil: «2,077 seguidores, 2,213 siguiendo, …». Con cifras abreviadas (12,3 mil · 1.2M) el valor es aproximado.
  // Si el formato no se reconoce con seguridad devuelve null: es preferible quedarse sin contadores a leer uno equivocado.
  const UNIT = { k: 1e3, mil: 1e3, mila: 1e3, tsd: 1e3, 'тыс': 1e3, m: 1e6, mill: 1e6, mio: 1e6, mi: 1e6, mln: 1e6, 'млн': 1e6, '万': 1e4, '萬': 1e4 };
  const parseCounts = html => {
    const tag = /<meta[^>]+(?:property="og:description"|name="description")[^>]*>/i.exec(html), c = tag && /content="([^"]*)"/i.exec(tag[0]); if (!c) return null;
    const text = c[1].replace(/&(?:nbsp|#160|#xa0|#8239|#x202f);/gi, ' ').replace(/[\u00a0\u202f\u2009]/g, ' ').trim();
    if (!/^\d/.test(text) ) return null; // la descripción propia empieza por los contadores; el resto del texto (nombre, @usuario) no se usa
    const rx = /(\d+(?:[.,' ]\d+)*)\s?([^\d\s,;]*)/y;
    const one = pos => {
      rx.lastIndex = pos; const m = rx.exec(text); if (!m) return null;
      const raw = m[1], unit = UNIT[lower(m[2]).replace(/\.$/, '')], end = rx.lastIndex;
      if (unit) { const v = parseFloat(raw.replace(/[' ]/g, '').replace(',', '.')); return Number.isFinite(v) ? { n: Math.round(v * unit), approx: true, end } : null; }
      if (!/^\d{1,3}(?:[.,' ]\d{3})*$/.test(raw) && !/^\d+$/.test(raw)) return null; // decimales sin una unidad conocida
      return { n: Number(raw.replace(/\D/g, '')), approx: false, end };
    };
    const f = one(0); if (!f) return null;
    const gap = text.slice(f.end).search(/\d/); if (gap < 0 || gap > 40) return null;
    const g = one(f.end + gap); if (!g) return null;
    return Number.isSafeInteger(f.n) && Number.isSafeInteger(g.n) ? { followers: f.n, following: g.n, approx: f.approx || g.approx } : null;
  };
  const real = {
    uid: () => cookie('ds_user_id'),
    async me(uid) {
      // 1) La misma consulta con la que la web de Instagram pinta tu perfil: son las cifras exactas que ves en él.
      //    Su identificador cambia con cada despliegue de Instagram, así que se toma del módulo ya cargado en la página.
      try {
        const q = typeof window.require === 'function' ? window.require('PolarisProfilePageContentQuery.graphql') : null, tk = q?.params?.id ? await getTokens() : null;
        if (tk) {
          const vars = { enable_integrity_filters: true, id: String(uid), render_surface: 'PROFILE' };
          for (const k in q.params.providedVariables || {}) { try { vars[k] = q.params.providedVariables[k].get(); } catch { vars[k] = false; } }
          const body = new URLSearchParams({ fb_dtsg: tk.fbDtsg, lsd: tk.lsd, fb_api_caller_class: 'RelayModern', fb_api_req_friendly_name: 'PolarisProfilePageContentQuery', variables: JSON.stringify(vars), server_timestamps: 'true', doc_id: String(q.params.id) });
          const res = await fetch('/api/graphql', { method: 'POST', credentials: 'same-origin', headers: headers({ 'Content-Type': 'application/x-www-form-urlencoded', 'X-FB-LSD': tk.lsd, 'X-FB-Friendly-Name': 'PolarisProfilePageContentQuery' }), body: body.toString(), signal: timeoutSignal() });
          if (loginRedirect(res) || res.status === 401) throw new ApiError(res.status, 'sin sesión', 'session');
          let u = null; try { u = JSON.parse((await res.text()).replace(/^for \(;;\);/, ''))?.data?.user; } catch { /* */ }
          if (u && String(u.pk ?? u.id) === String(uid) && Number.isSafeInteger(u.follower_count) && Number.isSafeInteger(u.following_count)) return { username: str(u.username), followers: u.follower_count, following: u.following_count, approx: false };
        }
      } catch (e) { if (e instanceof ApiError && e.kind === 'session') throw e; console.warn('[Órbita] no se pudo consultar el perfil', e); }
      // 2) Respaldo: la descripción de la página del perfil. Instagram la actualiza con retraso, así que se trata como cifra aproximada.
      try {
        const v = typeof window.require === 'function' ? window.require('PolarisViewer') : null, name = v && String(v.id) === String(uid) ? str(v.data?.username) : '';
        if (validName(name)) {
          const res = await fetch('/' + encodeURIComponent(name) + '/', { credentials: 'same-origin', signal: timeoutSignal() });
          if (loginRedirect(res) || res.status === 401) throw new ApiError(res.status, 'sin sesión', 'session');
          const c = res.ok ? parseCounts(await res.text()) : null; if (c) return { username: name, ...c, approx: true };
        }
      } catch (e) { if (e instanceof ApiError && e.kind === 'session') throw e; console.warn('[Órbita] no se pudo leer el perfil propio', e); }
      // 3) Último recurso: el endpoint clásico, un solo intento.
      try { const u = (await apiGet(`/api/v1/users/${uid}/info/`)).user; if (u && Number.isFinite(u.follower_count) && Number.isFinite(u.following_count)) return { username: str(u.username), followers: u.follower_count, following: u.following_count, approx: false }; } catch (e) { console.warn('[Órbita] no se pudieron leer los contadores del perfil', e); if (e instanceof ApiError && e.kind === 'session') throw e; }
      return null;
    },
    page: (kind, cursor, count, uid) => apiGet(`/api/v1/friendships/${uid}/${kind}/?count=${count}&search_surface=follow_list_page` + (cursor === undefined ? '' : `&max_id=${encodeURIComponent(cursor)}`)),
    // Relación actual con una cuenta: following = tú la sigues, followedBy = ella te sigue.
    // Se obtiene buscando su nombre en tus propias listas y comparando por ID: friendships/show y show_many no existen en la web.
    // { unknown: true } = la búsqueda no fue concluyente (demasiados resultados sin dar con la cuenta).
    async show(u, needFollowedBy) {
      const uid = cookie('ds_user_id'); if (!uid) throw new ApiError(401, 'sin sesión', 'session');
      const has = async kind => {
        let cursor;
        for (let p = 0; p < 3; p++) {
          const j = await apiGet(`/api/v1/friendships/${uid}/${kind}/?count=50&query=${encodeURIComponent(u.username)}&search_surface=follow_list_page` + (cursor === undefined ? '' : `&max_id=${encodeURIComponent(cursor)}`));
          if (!Array.isArray(j.users)) throw new ApiError(200, 'búsqueda en ' + kind + ': respuesta inesperada');
          if (j.users.some(r => safeId(r) === u.id)) return true;
          cursor = j.next_max_id; if (cursor == null || cursor === '' || j.has_more === false || !j.users.length) return false;
        }
        return null;
      };
      const following = await has('following'); if (following === null) return { unknown: true };
      if (!following) return { following: false, followedBy: false, requested: false };
      const followedBy = needFollowedBy ? await has('followers') : false; if (followedBy === null) return { unknown: true };
      return { following: true, followedBy, requested: false };
    },
    async unfollow(u, aborted) {
      const csrf = cookie('csrftoken'); if (!csrf) return { outcome: 'session', sent: false, detail: 'csrftoken ausente' };
      const tk = await getTokens(); if (!tk) return { outcome: 'session', sent: false, detail: 'no se encontraron los tokens fb_dtsg/lsd' };
      if (aborted()) return { outcome: 'aborted', sent: false };
      let jz = 0; for (let i = 0; i < tk.fbDtsg.length; i++) jz += tk.fbDtsg.charCodeAt(i);
      const body = new URLSearchParams({ container_module: 'profile', nav_chain: 'PolarisProfilePostsTabRoot:profilePage:1:via_cold_start', user_id: u.id, jazoest: '2' + jz, fb_dtsg: tk.fbDtsg });
      const extra = { 'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRFToken': csrf }; if (tk.revision) extra['X-Instagram-AJAX'] = tk.revision;
      const res = await fetch(`/api/v1/friendships/destroy/${encodeURIComponent(u.id)}/`, { method: 'POST', credentials: 'same-origin', headers: headers(extra), body: body.toString(), signal: timeoutSignal() });
      keepClaim(res);
      const text = await res.text().catch(() => ''); let j = null; try { j = JSON.parse(text.replace(/^for \(;;\);/, '')); } catch { /* */ }
      const err = JSON.stringify(j?.errors ?? j?.error ?? '') + ` ${j?.message ?? ''} ${j?.errorSummary ?? ''}`;
      const detail = `HTTP ${res.status}: ${err.trim() || text.slice(0, 160)}`;
      if (loginRedirect(res) || res.status === 401 || SESSION_RX.test(err) || j === null) { tokens = null; return { outcome: 'session', sent: true, detail }; }
      if (res.status === 429 || res.status === 403 || j.spam === true || BLOCK_RX.test(err)) return { outcome: 'blocked', sent: true, detail };
      if (!res.ok || j.errors || j.error || j.status !== 'ok') { tokens = null; return { outcome: 'failed', sent: true, detail }; }
      const fs = (j.friendship_status && typeof j.friendship_status === 'object') ? j.friendship_status : findFriendship(j);
      if (fs && fs.following === false && !fs.outgoing_request) return { outcome: 'unfollowed', sent: true, detail: 'confirmado' };
      const still = await stillFollowing(u); // respuesta ok pero sin estado: se confirma buscando la cuenta por ID entre tus seguidos
      return still === false ? { outcome: 'unfollowed', sent: true, detail: 'confirmado por búsqueda' } : { outcome: 'failed', sent: true, detail: still ? 'Instagram respondió ok pero la sigues siguiendo' : 'no se pudo confirmar' };
    },
  };
  const demo = (() => {
    const A = 'alina theo mara jon elias nadia remy ivy sofia cal mina owen lucia hugo vera bruno carla dario elsa fabio greta ivan julia karl'.split(' ');
    const B = 'frames walsh kim bell noor reyes park chen grant reed torres voss ortega lund marin costa prado ruiz sato vega wolf yates zamora'.split(' ');
    const cap = s => s[0].toUpperCase() + s.slice(1);
    // algunos usuarios empiezan por símbolo o número y algunos nombres llevan emojis, acentos o letras decorativas, para enseñar el orden
    const pre = i => (i % 19 === 4 ? '_' : i % 23 === 6 ? '7' : i % 29 === 9 ? '.x' : ''), deco = (i, n) => (i % 9 === 2 ? '✨ ' + n : i % 14 === 5 ? '𝓛𝓾𝓷𝓪 ' + n : i % 16 === 7 ? 'Álex ' + n : i % 21 === 3 ? '' : n);
    const mk = i => ({ pk_id: String(1000 + i), username: (pre(i) + A[i % 24] + '.' + B[(i * 7) % 23]).replace(/^\.x/, 'x_'), full_name: deco(i, cap(A[i % 24]) + ' ' + cap(B[(i * 7) % 23])), is_private: i % 5 === 0, is_verified: i % 17 === 0, profile_pic_url: i % 11 === 0 ? '' : 'demo' });
    const all = Array.from({ length: 320 }, (_, i) => mk(i));
    const lists = { following: all.slice(0, 200), followers: all.slice(60) };
    return {
      uid: () => 'demo',
      async me() { await sleep(200); return { username: 'cuenta.demo', followers: lists.followers.length, following: lists.following.length }; },
      async page(kind, cursor, count) { await sleep(120); const a = Number(cursor || 0), b = Math.min(lists[kind].length, a + Math.min(count, 40)); return { users: lists[kind].slice(a, b), next_max_id: b < lists[kind].length ? String(b) : undefined }; },
      // En la demo, una de cada 7 cuentas «ha empezado a seguirte» desde el escaneo, para enseñar la comprobación previa.
      async show(u) { await sleep(60); return { following: lists.following.some(x => x.pk_id === u.id), followedBy: lists.followers.some(x => x.pk_id === u.id) || Number(u.id) % 7 === 0, requested: false }; },
      async unfollow(u) { await sleep(250); if (Number(u.id) % 13 === 0) return { outcome: 'failed', sent: true, detail: 'fallo simulado' }; lists.following = lists.following.filter(x => x.pk_id !== u.id); return { outcome: 'unfollowed', sent: true, detail: 'demo' }; },
      hist: () => [[41, 231, 188], [33, 236, 191], [26, 234, 197], [19, 243, 196], [12, 251, 202], [7, 249, 201], [3, 258, 200]].map(([d, f, g]) => ({ at: Date.now() - d * DAY, f, g })),
      prev(followers) { const fresh = new Set(followers.slice(-9).map(u => u.id)); const ghosts = [9001, 9002, 9003].map((id, i) => ({ id: String(id), username: ['antiguo.fan', 'cuenta.borrada', 'ex.seguidor'][i], full_name: ['Antiguo Fan', 'Cuenta Borrada', 'Ex Seguidor'][i], pic: '', priv: i === 1, ver: false })); return { at: Date.now() - 3 * DAY, followers: [...followers.filter(u => !fresh.has(u.id)), ...ghosts, norm(all[3]), norm(all[21])] }; },
    };
  })();
  const api = DEMO ? demo : real;

