/* Órbita v4.0 — created by Luisber.
   Pegar en la consola estando en https://www.instagram.com (con sesión iniciada).
   Sin dependencias, sin peticiones a terceros. Todo se guarda en este navegador. */
(() => {
  'use strict';
  const VERSION = '4.1.0', APP = 'Órbita', AUTHOR = 'Luisber';
  const prior = window.__ORBITA__ || window.__IU2__; // __IU2__: versiones anteriores (Instagram Unfollowers)
  if (prior) {
    if (prior.version !== VERSION) alert(APP + ': hay otra versión cargada en esta pestaña. Recarga la página y vuelve a pegar el script.');
    else prior.show();
    return;
  }

  /* ───────────── entorno ───────────── */
  const HOST = location.hostname;
  const IS_IG = HOST === 'www.instagram.com';
  const DEMO = !IS_IG && (['localhost', '127.0.0.1', '[::1]', ''].includes(HOST) || HOST.endsWith('.localhost'));
  if (!IS_IG && !DEMO) { alert('Abre https://www.instagram.com, inicia sesión y pega el script allí.'); return; }
  const SCALE = DEMO ? 0.03 : 1; // en demo las esperas se aceleran

  const APP_ID = '936619743392459', ASBD_ID = '359341';
  const NO_PIC_IDS = ['44884218_345707102882519_2446069589734326272_n', '464760996_1254146839119862_3605321457742435801_n'];
  const DAY = 86400000, SCAN_COOLDOWN = 600000, BLOCK_BASE = 2 * 3600000, BLOCK_MAX = DAY, STALE_SCAN = DAY, TOKEN_TTL = 6 * 3600000, FETCH_TIMEOUT = 30000, CHUNK = 80, PART_TTL = 3 * 3600000, QUEUE_TTL = 7 * DAY;
  const K = { white: 'iu_whitelisted-results', lang: 'iu_language', blocked: 'iu_blocked_until', blockLvl: 'iu2_block_level', scanBlocked: 'iu2_scan_blocked', oldTimings: 'iu_timings', cfg: 'iu2_settings', daily: 'iu2_daily', ui: 'iu2_ui', done: 'iu2_done', queue: 'iu2_queue', left: 'iu2_left', theme: 'iu2_theme' }; // las claves conservan el prefijo antiguo para no perder datos al actualizar

