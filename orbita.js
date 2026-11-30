/* Órbita v3.0 — created by Luisber.
   Pegar en la consola estando en https://www.instagram.com (con sesión iniciada).
   Sin dependencias, sin peticiones a terceros. Todo se guarda en este navegador. */
(() => {
  'use strict';
  const VERSION = '3.0.0', APP = 'Órbita', AUTHOR = 'Luisber';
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
  const DAY = 86400000, SCAN_COOLDOWN = 600000, BLOCK_BASE = 2 * 3600000, BLOCK_MAX = DAY, STALE_SCAN = DAY, TOKEN_TTL = 6 * 3600000, FETCH_TIMEOUT = 30000, CHUNK = 80;
  const K = { white: 'iu_whitelisted-results', lang: 'iu_language', blocked: 'iu_blocked_until', blockLvl: 'iu2_block_level', scanBlocked: 'iu2_scan_blocked', oldTimings: 'iu_timings', cfg: 'iu2_settings', daily: 'iu2_daily', ui: 'iu2_ui', done: 'iu2_done' }; // las claves conservan el prefijo antiguo para no perder datos al actualizar

  /* ───────────── almacenamiento ───────────── */
  const ls = {
    raw(k) { try { return localStorage.getItem(k); } catch { return null; } },
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); return true; } catch (e) { console.warn('[Órbita] no se pudo guardar', k, e); return false; } },
    del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
  };
  const idb = (() => {
    let dbp;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('iu2', 1);
      let expired = false;
      const timer = setTimeout(() => { expired = true; rej(new Error('IndexedDB no responde')); }, 4000);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => {
        clearTimeout(timer);
        if (expired) { r.result.close(); return; }
        r.result.onversionchange = () => { r.result.close(); dbp = null; };
        res(r.result);
      };
      r.onerror = () => { clearTimeout(timer); rej(r.error); };
    }).catch(error => { dbp = null; throw error; }));
    const run = async (mode, work, signal) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('kv', mode);
        const abort = () => { try { tx.abort(); } catch { /* ya finalizada */ } };
        const timer = setTimeout(abort, 8000);
        const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
        let result;
        tx.oncomplete = () => {
          cleanup();
          try { resolve(result()); } catch (error) { reject(error); }
        };
        tx.onabort = () => { cleanup(); reject(tx.error || new Error('Transacción interrumpida')); };
        if (signal?.aborted) { abort(); return; }
        signal?.addEventListener('abort', abort, { once: true });
        try { result = work(tx.objectStore('kv')); }
        catch (error) { tx.abort(); reject(error); }
      });
    };
    return {
      read(uid) {
        return run('readonly', store => {
          const scan = store.get('scan:' + uid), lost = store.get('lost:' + uid), rev = store.get('rev:' + uid);
          return () => {
            const snapshot = scan.result, log = lost.result ?? [], version = rev.result ?? 0;
            if (snapshot && (snapshot.uid !== uid || !Number.isFinite(snapshot.at) || !Array.isArray(snapshot.followers) || !Array.isArray(snapshot.following)
                || (snapshot.gained != null && !Array.isArray(snapshot.gained)))) throw new Error('Escaneo guardado inválido');
            if (!Array.isArray(log) || !Number.isSafeInteger(version) || version < 0) throw new Error('Historial guardado inválido');
            // Una fila suelta inválida de una versión anterior se descarta; no inutiliza el historial entero.
            if (snapshot) { snapshot.followers = snapshot.followers.filter(validScanUser); snapshot.following = snapshot.following.filter(validScanUser); }
            return { scan: snapshot, lost: log.filter(validScanUser), rev: version };
          };
        });
      },
      save(uid, expected, scan, lost, guard, signal) {
        return run('readwrite', store => {
          const revision = store.get('rev:' + uid);
          let saved = false;
          revision.onsuccess = () => {
            if ((revision.result || 0) !== expected || !guard()) return;
            store.put(scan, 'scan:' + uid);
            store.put(lost, 'lost:' + uid);
            store.put(expected + 1, 'rev:' + uid);
            saved = true;
          };
          return () => saved;
        }, signal);
      },
      clear(uid) {
        return run('readwrite', store => {
          const revision = store.get('rev:' + uid);
          revision.onsuccess = () => {
            store.delete('scan:' + uid);
            store.delete('lost:' + uid);
            // También invalida el primer escaneo si se inició antes del borrado.
            const previous = revision.result;
            store.put(Number.isSafeInteger(previous) && previous >= 0 ? previous + 1 : 1, 'rev:' + uid);
          };
          return () => undefined;
        });
      },
    };
  })();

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

  /* ───────────── textos ───────────── */
  const T = {
    es: {
      historyUnavailable: 'No se pudo leer el historial. Los resultados de este escaneo solo estarán en esta pestaña.',
      historyDeleteFailed: 'No se pudo confirmar el borrado del historial. Vuelve a intentarlo.',
      historyChanged: 'El historial ha cambiado. Inicia un nuevo escaneo para comparar con la base actual.',
      eyebrow: 'Auditoría local de tu cuenta', title: 'Descubre quién sigue en tu órbita y quién ha salido de ella.',
      desc: 'Órbita escanea tus seguidores y seguidos, te dice quién no te sigue de vuelta y quién te ha dejado de seguir, y actúa solo sobre las cuentas que elijas. Todo ocurre en este navegador.',
      credit: 'Creado por',
      scan: 'Iniciar escaneo', rescan: 'Nuevo escaneo', loadLast: 'Ver último escaneo · %s', demo: 'Modo demo · datos ficticios', home: 'Inicio',
      p1: 'Historial', p1d: 'Cada escaneo se compara con el anterior para detectar quién te dejó de seguir.',
      p2: 'Lista blanca', p2d: 'Las cuentas protegidas nunca entran en la cola de unfollow.',
      p3: 'Doble comprobación', p3d: 'Antes de cada unfollow se verifica en Instagram que esa cuenta sigue sin seguirte.',
      tSum: 'Resumen', sumTitle: 'Tu órbita, de un vistazo', sumBackL: 'te siguen de vuelta', sumLine: 'De las %s cuentas que sigues, %s te siguen de vuelta y %s no.', sumSee: 'Ver quién no te sigue',
      kNon: 'Las sigues y no te siguen', kLost: 'Desde que usas Órbita', kGained: 'Desde el escaneo anterior', kFans: 'Te siguen y tú no', kMutual: 'Os seguís mutuamente', kWhite: 'Cuentas protegidas',
      s1: 'Escanea', s1d: 'Órbita lee tus seguidores y seguidos. Tarda unos minutos.', s2: 'Revisa', s2d: 'Mira quién no te sigue, quién se fue y quién es nuevo.', s3: 'Decide', s3d: 'Protege a quien quieras y deja de seguir al resto, con pausas de seguridad.',
      tNon: 'No te siguen', tLost: 'Te dejaron de seguir', tGained: 'Nuevos seguidores', tFans: 'No sigues de vuelta', tMutual: 'Mutuos', tWhite: 'Lista blanca',
      search: 'Buscar usuario o nombre…', settings: 'Ajustes', close: 'Ocultar', lang: 'Cambiar idioma', dismiss: 'Cerrar aviso', sort: 'Orden', options: 'Filtros y opciones',
      followers: 'seguidores', following: 'seguidos',
      show: 'Mostrar', fVerified: 'Verificadas', fPrivate: 'Privadas', fNoPic: 'Sin foto',
      quick: 'Selección rápida', lists: 'Listas', lastScan: 'Escaneo', prevScan: 'Comparado con', firstScan: 'primer escaneo',
      sortAz: 'Usuario A → Z', sortZa: 'Usuario Z → A', sortNaz: 'Nombre A → Z', sortNza: 'Nombre Z → A', sortDef: 'Orden de Instagram', grpSym: 'Símbolos', grpNum: 'Números', allIni: 'Todo', initials: 'Filtrar por inicial', invert: 'Invertir', nAccounts: '%s cuentas', clearFilters: 'Quitar búsqueda y filtros',
      selAllN: 'Seleccionar las %s', shown: '%s cuentas', selN: '%s seleccionadas', hiddenSel: '%s más ocultas por la búsqueda o los filtros (no se incluyen)', selUser: 'Seleccionar @%s',
      copy: 'Copiar', copied: 'Lista copiada (%s usuarios)', clear: 'Limpiar',
      addWhite: 'Proteger', rmWhite: 'Quitar de lista blanca', whiteAdd1: 'Añadir a lista blanca', whiteRm1: 'Quitar de lista blanca',
      unfollowN: 'Dejar de seguir (%s)', private: 'Privada', verified: 'Verificada', stillFollow: 'Aún le sigues', protected: 'Protegida',
      eNon: 'Todas las cuentas que sigues te siguen de vuelta.', eLost: 'Nadie te ha dejado de seguir desde que usas Órbita.',
      eLostFirst: 'Instagram no guarda este historial: a partir de este escaneo, cada vez que vuelvas a escanear verás aquí quién te ha dejado de seguir.',
      eGained: 'Sin seguidores nuevos desde el escaneo anterior.', eGainedFirst: 'Aparecerán aquí a partir del segundo escaneo.',
      eFans: 'Sigues a todos tus seguidores.', eMutual: 'Sin seguidores mutuos.', eWhite: 'Tu lista blanca está vacía. Pulsa la estrella de una cuenta para protegerla.', eFilter: 'Ninguna cuenta coincide con la búsqueda o los filtros.',
      eShort: 'El escaneo se interrumpió antes de terminar tu lista de seguidos, así que esta lista no se puede calcular. Vuelve a escanear más tarde.', passN: 'pasada %s',
      wFollowingShort: 'Instagram ha devuelto %s de tus %s seguidos: a veces omite algunas cuentas. Esta lista puede estar incompleta y «No sigues de vuelta» puede incluir cuentas que sí sigues.',
      hLost: 'Registro acumulado: cada cuenta lleva la fecha en que se detectó. Puede incluir cuentas desactivadas o eliminadas.', hGained: 'Seguidores nuevos desde el %s.',
      wPartial: 'Escaneo incompleto: se interrumpió antes de revisar todas las cuentas. El unfollow está desactivado; vuelve a escanear más tarde.',
      wShort: 'El escaneo contiene %s seguidores y tu perfil indica %s. «No te siguen» puede incluir gente que sí te sigue. Este escaneo no se guarda en el historial; repítelo más tarde.',
      wNoCounts: 'No se pudieron leer los contadores de tu perfil, así que no se puede saber si las listas están completas. Este escaneo no se guarda en el historial.',
      wMass: 'Faltan %s seguidores respecto al escaneo anterior, más de lo creíble: probablemente Instagram devolvió una lista incompleta. Este escaneo no se guarda en el historial.',
      wStale: 'Este escaneo es del %s y puede estar desactualizado. Antes de cada unfollow se vuelve a comprobar la relación; si no es posible, la cola se detiene.',
      scanning: 'Escaneando', phF: 'Cargando tus seguidores', phG: 'Revisando a quién sigues', loadedF: 'Seguidores cargados', loadedG: 'Seguidos revisados', foundNon: 'No te siguen (por ahora)',
      etaLeft: 'Quedan ~%s', etaCalc: 'Calculando tiempo…', paused: 'En pausa', pause: 'Pausar', resume: 'Reanudar', cancel: 'Cancelar', stop: 'Detener',
      wCooldown: 'Instagram pide una pausa · reintento en %s', wSafety: 'Pausa de seguridad para proteger tu cuenta · continúa sola en %s', wNext: 'Siguiente en %s', pauseHint: 'Cada %s unfollows Órbita espera %s para que Instagram no bloquee tu cuenta. No hace falta que hagas nada; puedes cambiarlo en Ajustes.',
      scanDone: 'Escaneo completado: %s no te siguen', scanLost: '%s cuentas te han dejado de seguir', scanCancelled: 'Escaneo cancelado',
      scanFailF: 'No se pudo cargar tu lista de seguidores. Inténtalo más tarde.', scanFailG: 'No se pudo cargar tu lista de seguidos. Inténtalo más tarde.',
      notLogged: 'No hay sesión de Instagram activa. Inicia sesión, recarga y vuelve a intentarlo.', accountChanged: 'La cuenta de Instagram activa no es la del escaneo. Inicia un nuevo escaneo.',
      blocked: 'Enfriamiento activo tras un bloqueo de Instagram. Espera %s.', scanBlocked: 'Instagram limitó las lecturas hace poco. Espera %s antes de escanear.', loaded: 'Escaneo del %s cargado', storeFail: 'No se pudo guardar en el navegador (almacenamiento lleno o bloqueado).',
      cTitle: '¿Dejar de seguir a %s cuentas?', cBody: 'Tiempo estimado: ~%s. Puedes pausar o detener la cola en cualquier momento.',
      cLimit: 'Límite de 24 h: ahora solo se procesarán %s de las %s seleccionadas.', cUnreliable: 'El último escaneo no era fiable: se comprobará cada cuenta antes de actuar.',
      cPrecheck: 'Antes de cada unfollow se comprueba en Instagram: si la cuenta ya te sigue o está protegida, se omite.', cFollowers: 'Atención: %s de estas cuentas SÍ te siguen. Se dejarán de seguir igualmente.',
      limitHit: 'Has alcanzado tu límite de %s unfollows en 24 h. Cámbialo en Ajustes o continúa más tarde.',
      qRunning: 'Dejando de seguir…', qDone: 'Cola terminada', qStopped: 'Cola detenida', qBlocked: 'Instagram bloqueó la acción', qLimit: 'Límite de 24 h alcanzado',
      qBlockedD: 'La cola se detuvo para proteger tu cuenta. No reintentes hasta dentro de %s.', qLimitD: 'Continúa cuando hayan pasado 24 h desde los primeros unfollows.',
      qAccount: 'Cambió la cuenta activa', qAccountD: 'La sesión de Instagram ya no es la del escaneo. No se ha enviado nada más.',
      qSession: 'Sesión caducada o respuesta inesperada', qSessionD: 'Recarga Instagram, inicia sesión y vuelve a pegar el script.',
      qFails: 'Tres fallos seguidos', qFailsD: 'La cola se detuvo por precaución. Revisa la consola y vuelve a intentarlo más tarde.',
      qNoverify: 'No se pudo verificar', qNoverifyD: 'Instagram no deja comprobar ahora mismo la relación con estas cuentas. No se ha enviado nada más; inténtalo más tarde.',
      qBusy: 'Ya hay una cola en otra pestaña', qBusyD: 'Espera a que termine o detenla allí.', qStorage: 'No se pudo registrar el límite', qStorageD: 'El almacenamiento del navegador falló y no se puede contar el límite de 24 h.',
      ok: 'Correctos', failed: 'Fallidos', skipped: 'Omitidas', pending: 'Pendientes', today: 'Últimas 24 h',
      back: 'Volver a resultados', retry: 'Reintentar fallidos (%s)', lPend: 'Pendiente:', cont: 'Continuar con las %s pendientes', copyPend: 'Copiar pendientes', filterBy: 'Ver solo: %s', pendHint: 'Quedaron %s cuentas sin procesar. Están arriba del registro y siguen seleccionadas en la lista.',
      lOk: 'Dejaste de seguir a', lFail: 'No se pudo dejar de seguir a', lSkip: 'Omitida',
      skWhite: 'protegida', skUnknown: 'no se pudo verificar', skNotFollowing: 'ya no aparece entre tus seguidos', skFollows: 'ahora te sigue',
      sTitle: 'Ajustes', preset: 'Ritmo', prSafe: 'Seguro', prBalanced: 'Equilibrado', prFast: 'Rápido', gScan: 'Escaneo', gUnf: 'Unfollow',
      scanDelay: 'Espera entre páginas', scanPause: 'Pausa larga', scanPauseEvery: 'Pausa larga cada', pageSize: 'Usuarios por petición',
      unfollowDelay: 'Espera entre unfollows', unfollowPause: 'Pausa larga', unfollowPauseEvery: 'Pausa larga cada', maxPerDay: 'Límite en 24 h',
      uS: 's', uPages: 'páginas', uUsers: 'usuarios', uUnf: 'unfollows', uDay: 'unfollows',
      est: 'Con estos valores: 50 unfollows ≈ %s · 100 ≈ %s', warn: 'Valores más agresivos aumentan el riesgo de bloqueo temporal de tu cuenta. Úsalo bajo tu propia responsabilidad.',
      wlTitle: 'Lista blanca · se guarda al instante', wlCount: '%s cuentas protegidas', export: 'Exportar', import: 'Importar', replace: 'Reemplazar al importar', paste: 'Pegar usuarios', pastePh: 'Pega nombres de usuario separados por comas, espacios o saltos de línea…', add: 'Añadir',
      wlClear: 'Vaciar', wlClearQ: '¿Vaciar la lista blanca?', wlClearD: 'Las %s cuentas dejarán de estar protegidas.', wlAdded: '%s cuentas añadidas a la lista blanca', wlNone: 'No se encontraron usuarios nuevos válidos.', wlBad: 'Archivo no válido: se esperaba una lista de usuarios.',
      data: 'Datos guardados', dataClear: 'Borrar historial de escaneos', dataQ: '¿Borrar el historial?', dataD: 'Se eliminará el último escaneo y el registro de quién te dejó de seguir. La lista blanca se conserva.', dataDone: 'Historial borrado', dataBusy: 'Espera a que termine el proceso en curso.',
      save: 'Guardar', yes: 'Confirmar', leaveQ: '¿Detener el proceso en curso?', leaveD: 'Hay un proceso activo. Si sales ahora se interrumpirá.', saved: 'Ajustes guardados',
    },
    en: {
      historyUnavailable: 'Could not read the history. Results from this scan will only be available in this tab.',
      historyDeleteFailed: 'Could not confirm deletion of the history. Please try again.',
      historyChanged: 'The history has changed. Start a new scan to compare against the current baseline.',
      eyebrow: 'Local account audit', title: 'See who is still in your orbit and who has left it.',
      desc: 'Órbita scans your followers and following, shows who doesn’t follow you back and who unfollowed you, and acts only on the accounts you choose. Everything stays in this browser.',
      credit: 'Created by',
      scan: 'Start scan', rescan: 'New scan', loadLast: 'View last scan · %s', demo: 'Demo mode · fake data', home: 'Home',
      p1: 'History', p1d: 'Each scan is compared with the previous one to detect who unfollowed you.',
      p2: 'Whitelist', p2d: 'Protected accounts never enter the unfollow queue.',
      p3: 'Double check', p3d: 'Before each unfollow Órbita verifies on Instagram that the account still doesn’t follow you.',
      tSum: 'Summary', sumTitle: 'Your orbit at a glance', sumBackL: 'follow you back', sumLine: 'Of the %s accounts you follow, %s follow you back and %s don’t.', sumSee: 'See who doesn’t follow back',
      kNon: 'You follow them, they don’t follow you', kLost: 'Since you started using Órbita', kGained: 'Since the previous scan', kFans: 'They follow you, you don’t', kMutual: 'You follow each other', kWhite: 'Protected accounts',
      s1: 'Scan', s1d: 'Órbita reads your followers and following. It takes a few minutes.', s2: 'Review', s2d: 'See who doesn’t follow back, who left and who is new.', s3: 'Decide', s3d: 'Protect whoever you want and unfollow the rest, with safety pauses.',
      tNon: 'Don’t follow back', tLost: 'Unfollowed you', tGained: 'New followers', tFans: 'You don’t follow back', tMutual: 'Mutuals', tWhite: 'Whitelist',
      search: 'Search username or name…', settings: 'Settings', close: 'Hide', lang: 'Switch language', dismiss: 'Dismiss', sort: 'Sort', options: 'Filters and options',
      followers: 'followers', following: 'following',
      show: 'Show', fVerified: 'Verified', fPrivate: 'Private', fNoPic: 'No picture',
      quick: 'Quick select', lists: 'Lists', lastScan: 'Scan', prevScan: 'Compared with', firstScan: 'first scan',
      sortAz: 'Username A → Z', sortZa: 'Username Z → A', sortNaz: 'Name A → Z', sortNza: 'Name Z → A', sortDef: 'Instagram order', grpSym: 'Symbols', grpNum: 'Numbers', allIni: 'All', initials: 'Filter by initial', invert: 'Invert', nAccounts: '%s accounts', clearFilters: 'Clear search and filters',
      selAllN: 'Select all %s', shown: '%s accounts', selN: '%s selected', hiddenSel: '%s more hidden by the search or filters (not included)', selUser: 'Select @%s',
      copy: 'Copy', copied: 'List copied (%s users)', clear: 'Clear',
      addWhite: 'Protect', rmWhite: 'Remove from whitelist', whiteAdd1: 'Add to whitelist', whiteRm1: 'Remove from whitelist',
      unfollowN: 'Unfollow (%s)', private: 'Private', verified: 'Verified', stillFollow: 'You still follow', protected: 'Protected',
      eNon: 'Everyone you follow follows you back.', eLost: 'Nobody has unfollowed you since you started using Órbita.',
      eLostFirst: 'Instagram keeps no such history: from this scan on, every new scan will show here who unfollowed you.',
      eGained: 'No new followers since the previous scan.', eGainedFirst: 'They will show up here from the second scan on.',
      eFans: 'You follow all of your followers.', eMutual: 'No mutual followers.', eWhite: 'Your whitelist is empty. Click an account’s star to protect it.', eFilter: 'No account matches the search or filters.',
      eShort: 'The scan was interrupted before your following list was complete, so this list cannot be computed. Scan again later.', passN: 'pass %s',
      wFollowingShort: 'Instagram returned %s of your %s following: it sometimes omits a few accounts. This list may be incomplete, and “You don’t follow back” may include accounts you do follow.',
      hLost: 'Cumulative log: each account carries the date it was detected. May include deactivated or deleted accounts.', hGained: 'New followers since %s.',
      wPartial: 'Incomplete scan: it was interrupted before every account was checked. Unfollow is disabled; scan again later.',
      wShort: 'The scan contains %s followers and your profile reports %s. “Don’t follow back” may include people who do follow you. This scan is not saved to history; try again later.',
      wNoCounts: 'Your profile counters could not be read, so there is no way to know whether the lists are complete. This scan is not saved to history.',
      wMass: '%s followers are missing compared with the previous scan, more than is plausible: Instagram probably returned an incomplete list. This scan is not saved to history.',
      wStale: 'This scan is from %s and may be outdated. The relationship is re-checked before each unfollow; if that is not possible the queue stops.',
      scanning: 'Scanning', phF: 'Loading your followers', phG: 'Checking who you follow', loadedF: 'Followers loaded', loadedG: 'Following checked', foundNon: 'Not following back (so far)',
      etaLeft: '~%s left', etaCalc: 'Estimating time…', paused: 'Paused', pause: 'Pause', resume: 'Resume', cancel: 'Cancel', stop: 'Stop',
      wCooldown: 'Instagram asked for a pause · retrying in %s', wSafety: 'Safety pause to protect your account · resumes by itself in %s', wNext: 'Next in %s', pauseHint: 'Every %s unfollows Órbita waits %s so Instagram does not block your account. You do not need to do anything; you can change it in Settings.',
      scanDone: 'Scan complete: %s don’t follow you back', scanLost: '%s accounts unfollowed you', scanCancelled: 'Scan cancelled',
      scanFailF: 'Could not load your followers list. Try again later.', scanFailG: 'Could not load your following list. Try again later.',
      notLogged: 'No active Instagram session. Log in, reload and try again.', accountChanged: 'The active Instagram account is not the scanned one. Start a new scan.',
      blocked: 'Cooldown active after an Instagram block. Wait %s.', scanBlocked: 'Instagram rate-limited reads recently. Wait %s before scanning.', loaded: 'Scan from %s loaded', storeFail: 'Could not save to the browser (storage full or blocked).',
      cTitle: 'Unfollow %s accounts?', cBody: 'Estimated time: ~%s. You can pause or stop the queue at any time.',
      cLimit: '24 h limit: only %s of the %s selected will be processed now.', cUnreliable: 'The last scan was not reliable: every account will be checked before acting.',
      cPrecheck: 'Each account is checked on Instagram right before unfollowing: if it now follows you or is protected, it is skipped.', cFollowers: 'Warning: %s of these accounts DO follow you. They will be unfollowed anyway.',
      limitHit: 'You reached your limit of %s unfollows in 24 h. Change it in Settings or continue later.',
      qRunning: 'Unfollowing…', qDone: 'Queue finished', qStopped: 'Queue stopped', qBlocked: 'Instagram blocked the action', qLimit: '24 h limit reached',
      qBlockedD: 'The queue stopped to protect your account. Do not retry for %s.', qLimitD: 'Continue once 24 h have passed since the first unfollows.',
      qAccount: 'Active account changed', qAccountD: 'The Instagram session is no longer the scanned one. Nothing else was sent.',
      qSession: 'Session expired or unexpected response', qSessionD: 'Reload Instagram, log in and paste the script again.',
      qFails: 'Three failures in a row', qFailsD: 'The queue stopped as a precaution. Check the console and try again later.',
      qNoverify: 'Could not verify', qNoverifyD: 'Instagram is not letting the relationship be checked right now. Nothing else was sent; try again later.',
      qBusy: 'A queue is already running in another tab', qBusyD: 'Wait for it to finish or stop it there.', qStorage: 'Could not record the limit', qStorageD: 'Browser storage failed, so the 24 h limit cannot be counted.',
      ok: 'Succeeded', failed: 'Failed', skipped: 'Skipped', pending: 'Pending', today: 'Last 24 h',
      back: 'Back to results', retry: 'Retry failed (%s)', lPend: 'Pending:', cont: 'Continue with the %s pending', copyPend: 'Copy pending', filterBy: 'Show only: %s', pendHint: '%s accounts were left unprocessed. They are at the top of the log and are still selected in the list.',
      lOk: 'Unfollowed', lFail: 'Could not unfollow', lSkip: 'Skipped',
      skWhite: 'protected', skUnknown: 'could not verify', skNotFollowing: 'no longer in your following list', skFollows: 'now follows you',
      sTitle: 'Settings', preset: 'Pace', prSafe: 'Safe', prBalanced: 'Balanced', prFast: 'Fast', gScan: 'Scan', gUnf: 'Unfollow',
      scanDelay: 'Wait between pages', scanPause: 'Long pause', scanPauseEvery: 'Long pause every', pageSize: 'Users per request',
      unfollowDelay: 'Wait between unfollows', unfollowPause: 'Long pause', unfollowPauseEvery: 'Long pause every', maxPerDay: 'Limit per 24 h',
      uS: 's', uPages: 'pages', uUsers: 'users', uUnf: 'unfollows', uDay: 'unfollows',
      est: 'With these values: 50 unfollows ≈ %s · 100 ≈ %s', warn: 'More aggressive values raise the risk of a temporary block on your account. Use at your own risk.',
      wlTitle: 'Whitelist · saved instantly', wlCount: '%s protected accounts', export: 'Export', import: 'Import', replace: 'Replace on import', paste: 'Paste usernames', pastePh: 'Paste usernames separated by commas, spaces or new lines…', add: 'Add',
      wlClear: 'Empty', wlClearQ: 'Empty the whitelist?', wlClearD: 'The %s accounts will no longer be protected.', wlAdded: '%s accounts added to the whitelist', wlNone: 'No new valid usernames found.', wlBad: 'Invalid file: expected a list of users.',
      data: 'Stored data', dataClear: 'Delete scan history', dataQ: 'Delete history?', dataD: 'The last scan and the record of who unfollowed you will be removed. The whitelist is kept.', dataDone: 'History deleted', dataBusy: 'Wait for the running process to finish.',
      save: 'Save', yes: 'Confirm', leaveQ: 'Stop the running process?', leaveD: 'A process is active. Leaving now will interrupt it.', saved: 'Settings saved',
    },
  };

  /* ───────────── estado ───────────── */
  const SORTS = ['az', 'za', 'naz', 'nza', 'def'];
  const UI = (() => { const u = ls.get(K.ui, null); return u && typeof u === 'object' ? u : {}; })();
  const S = {
    lang: (() => { const l = ls.raw(K.lang); return l === 'en' || l === 'es' ? l : (navigator.language || '').toLowerCase().startsWith('en') ? 'en' : 'es'; })(),
    cfg: loadCfg(), view: 'home', tab: 'non', search: '', initial: null, sort: SORTS.includes(UI.sort) ? UI.sort : 'az', filters: { verified: UI.filters?.verified !== false, private: UI.filters?.private !== false, nopic: UI.filters?.nopic !== false },
    me: null, scan: null, lostLog: [], cached: null, confirming: false, historyEpoch: 0,
    cats: { non: [], lost: [], gained: [], fans: [], mutual: [], white: [] },
    idx: { fIds: new Set(), fNames: new Set(), gIds: new Set() }, byId: new Map(), byName: new Map(),
    selected: new Set(), whitelist: [], wIds: new Set(), wNames: new Set(), job: null,
  };
  const TABS = [['sum', 'tSum'], ['non', 'tNon'], ['lost', 'tLost'], ['gained', 'tGained'], ['fans', 'tFans'], ['mutual', 'tMutual'], ['white', 'tWhite']];
  const t = (k, ...a) => { let s = (T[S.lang] || T.es)[k] ?? T.es[k] ?? k; for (const v of a) s = s.replace('%s', v); return s; };
  const nf = n => Number(n).toLocaleString(S.lang);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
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
    c.white = S.whitelist; c.lost = S.lostLog;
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
    for (const u of S.whitelist) if (!S.byId.has(u.id)) S.byId.set(u.id, u);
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
      async page(kind, cursor, count) { await sleep(120); const a = Number(cursor || 0), b = Math.min(lists[kind].length, a + count); return { users: lists[kind].slice(a, b), next_max_id: b < lists[kind].length ? String(b) : undefined }; },
      // En la demo, una de cada 7 cuentas «ha empezado a seguirte» desde el escaneo, para enseñar la comprobación previa.
      async show(u) { await sleep(60); return { following: lists.following.some(x => x.pk_id === u.id), followedBy: lists.followers.some(x => x.pk_id === u.id) || Number(u.id) % 7 === 0, requested: false }; },
      async unfollow(u) { await sleep(250); if (Number(u.id) % 13 === 0) return { outcome: 'failed', sent: true, detail: 'fallo simulado' }; lists.following = lists.following.filter(x => x.pk_id !== u.id); return { outcome: 'unfollowed', sent: true, detail: 'demo' }; },
      prev(followers) { const ghosts = [9001, 9002, 9003].map((id, i) => ({ id: String(id), username: ['antiguo.fan', 'cuenta.borrada', 'ex.seguidor'][i], full_name: ['Antiguo Fan', 'Cuenta Borrada', 'Ex Seguidor'][i], pic: '', priv: i === 1, ver: false })); return { at: Date.now() - 3 * DAY, followers: [...followers.slice(0, -5), ...ghosts, norm(all[3]), norm(all[21])] }; },
    };
  })();
  const api = DEMO ? demo : real;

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
  async function whilePaused(job) { while (job.paused) { if (job.cancelled) throw CANCEL; await sleep(250); } if (job.cancelled) throw CANCEL; }
  function cancelJob(job) { job.cancelled = true; job.controller?.abort(); }

  async function runScan() {
    if (jobActive() || S.confirming) return;
    if (scanBlockedLeft()) return toast(t('scanBlocked', fmtDur(scanBlockedLeft())), 'warn');
    const uid = api.uid(); if (!uid) return toast(t('notLogged'), 'err');
    const job = S.job = { type: 'scan', phase: 'followers', f: 0, g: 0, non: 0, started: Date.now(), paused: false, cancelled: false, wait: null, controller: new AbortController() };
    S.historyEpoch++; S.lostLog = [];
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
          return null;
        }
      }
    };
    // true = lista completa; false = interrumpida o incoherente (página vacía con cursor, cursor repetido, formato raro)
    const walk = async (kind, expected, onUsers, size = cfg.pageSize) => {
      let cursor; const seen = new Set();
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
        seen.add(String(next)); cursor = next;
        await wait(jitter(cfg.scanDelay, 0.6), job, null);
        if (++pages % cfg.scanPauseEvery === 0) await wait(jitter(cfg.scanPause, 0.3), job, 'wSafety');
      }
      return false;
    };
    const fail = (key, kind = 'err') => { S.job = null; S.view = 'home'; renderAll(); toast(t(key), kind); };
    try {
      const history = await idb.read(uid).catch(() => null);
      guard();
      if (!history) toast(t('historyUnavailable'), 'warn');
      if (history?.scan?.uid === uid) S.cached = { at: history.scan.at };
      const me = await api.me(uid); guard();
      S.me = me ? { id: uid, ...me } : { id: uid };
      renderAll();
      const fMap = new Map(), gMap = new Map(), fNames = new Set();
      // Margen entre lo escaneado y el contador del perfil (Instagram nunca cuadra al milímetro): 2 %, o 6 % si el contador viene abreviado. En cuentas pequeñas el margen se reduce para no dar por bueno «0 de 3».
      const short = (have, want) => { if (!Number.isSafeInteger(want) || want < 0) return true; const tol = Math.max(Math.ceil(want * (S.me.approx ? 0.06 : 0.02)), want >= 30 ? 3 : want >= 10 ? 1 : 0); return Math.abs(have - want) > tol; };
      const okF = await walk('followers', S.me.followers, rows => { for (const u of rows) if (!fMap.has(u.id)) { fMap.set(u.id, u); fNames.add(lower(u.username)); } job.f = fMap.size; });
      guard(); if (!okF) return fail('scanFailF');
      job.phase = 'following';
      const addG = rows => { for (const u of rows) if (!gMap.has(u.id)) { gMap.set(u.id, u); if (!fMap.has(u.id) && !fNames.has(lower(u.username))) job.non++; } job.g = gMap.size; };
      // Instagram reordena «seguidos» entre una petición y la siguiente: una sola pasada trae repetidos y deja huecos (comprobado en la web real).
      // Se repite con páginas grandes, uniendo resultados, hasta cuadrar con el perfil o hasta que una pasada casi no aporte cuentas nuevas.
      let okG = false;
      for (let pass = 1; pass <= 4; pass++) {
        const before = gMap.size; job.pass = pass;
        const ok = await walk('following', S.me.following, addG, Math.max(cfg.pageSize, 200)); guard();
        okG = okG || ok;
        if (!ok || !short(gMap.size, S.me.following) || (pass > 1 && gMap.size - before <= Math.max(2, before * 0.005))) break;
        if (pass < 4) await wait(jitter(cfg.scanPause, 0.3), job, 'wSafety');
      }
      if (!okG && !gMap.size) return fail('scanFailG');
      const followers = [...fMap.values()], following = [...gMap.values()];
      const sc = { uid, at: Date.now(), me: S.me, followers, following, complete: okG, reliable: true, why: null, followingShort: short(following.length, S.me.following), gained: null, prevAt: null, missing: 0 };
      if (S.me.followers == null) { sc.reliable = false; sc.why = 'nocounts'; } else if (short(followers.length, S.me.followers)) { sc.reliable = false; sc.why = 'short'; }
      let lostLog = Array.isArray(history?.lost) ? history.lost : [], newLost = 0;
      const prev = history?.scan || (DEMO ? demo.prev(followers) : null);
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
          if (history) {
            let saved;
            try { saved = await idb.save(uid, history.rev, sc, lostLog, () => !job.cancelled && api.uid() === uid, job.controller.signal); }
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
      S.scan = sc; S.lostLog = lostLog; S.job = null; S.tab = 'sum'; S.initial = null; derive(); upgradeWhite(); renderAll();
      toast(t('scanDone', nf(S.cats.non.filter(u => !isWhite(u)).length)), 'ok');
      if (newLost) toast(t('scanLost', nf(newLost)), 'warn');
    } catch (e) {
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
    S.scan = sc; S.me = sc.me || { id: uid }; S.lostLog = Array.isArray(history.lost) ? history.lost : [];
    S.selected.clear(); S.tab = 'sum'; S.initial = null; S.view = 'results'; derive(); upgradeWhite(); renderAll();
    toast(t('loaded', fmtDate(sc.at)));
  }

  async function startUnfollow() {
    if (S.confirming || jobActive()) return;
    const uid = api.uid();
    if (!S.scan || uid !== S.scan.uid) return toast(t('accountChanged'), 'warn');
    const all = unfollowable(); if (!all.length) return;
    if (blockedLeft()) return toast(t('blocked', fmtDur(blockedLeft())), 'warn');
    const room = S.cfg.maxPerDay - dailyCount();
    if (room <= 0) return toast(t('limitHit', S.cfg.maxPerDay), 'warn');
    const list = all.slice(0, room), fromNon = S.tab === 'non';
    const theyFollow = list.filter(u => S.idx.fIds.has(u.id)).length;
    const notes = [h('div', { class: 'names' }, list.map(u => '@' + u.username).join(', '))];
    if (!fromNon && theyFollow) notes.push(h('b', null, t('cFollowers', nf(theyFollow))));
    if (fromNon) notes.push(t('cPrecheck'));
    if (list.length < all.length) notes.push(t('cLimit', list.length, all.length));
    if (!S.scan.reliable) notes.push(t('cUnreliable'));
    S.confirming = true; let ok = false;
    try { ok = await confirmDlg(t('cTitle', nf(list.length)), t('cBody', fmtDur(estUnfollow(list.length))), { danger: true, ok: t('unfollowN', list.length), notes }); } finally { S.confirming = false; }
    if (ok && !jobActive()) runUnfollow(list, { uid, skipFollowers: fromNon });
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
      for (let i = 0; i < list.length; i++) {
        await whilePaused(job);
        const u = list[i];
        const record = (status, detail) => { job.done++; job[status]++; const e = { user: u, status, detail, n: job.done }; job.log.push(e); addLog(e); renderStatus(); };
        // Todo se vuelve a comprobar justo antes de cada envío: cuenta activa, bloqueo, límite, lista blanca y relación.
        if (api.uid() !== job.uid) { job.reason = 'account'; return; }
        if (blockedLeft()) { job.reason = 'blocked'; return; }
        if (dailyCount() >= S.cfg.maxPerDay) { job.reason = 'limit'; return; }
        setWhitelist(readWhite(), false);
        if (isWhite(u)) { record('skip', t('skWhite')); continue; }
        {
          let s = null, skip = null;
          try { s = await api.show(u, opt.skipFollowers); if (s.unknown) { s = null; skip = t('skUnknown'); } } catch (e) {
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
        if (ok) { streak = 0; S.selected.delete(u.id); dropFollowing(u); } else { streak++; console.warn(`[Órbita] unfollow no confirmado (${u.username}): ${res.detail}`); }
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

  /* ───────────── DOM ───────────── */
  const h = (tag, props, ...kids) => {
    const el = document.createElement(tag);
    for (const k in props || {}) {
      const v = props[k]; if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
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
    userx: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM18 8l5 5M23 8l-5 5',
  };
  const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const icon = name => { const s = svgEl('svg', { viewBox: '0 0 24 24', class: 'ic', 'aria-hidden': 'true' }); s.append(svgEl('path', { d: ICONS[name] })); return s; };
  // Logo: un planeta, su órbita y un satélite.
  const logo = () => { const s = svgEl('svg', { viewBox: '0 0 24 24', class: 'ic', 'aria-hidden': 'true' }); s.append(svgEl('ellipse', { cx: 12, cy: 12, rx: 10, ry: 4.3, transform: 'rotate(-28 12 12)' }), svgEl('circle', { cx: 12, cy: 12, r: 3.1, class: 'fill' }), svgEl('circle', { cx: 20.8, cy: 7.3, r: 1.7, class: 'fill' })); return s; };
  // Ilustración de la pantalla de inicio: un planeta con tres órbitas y satélites en movimiento.
  const orbitArt = () => {
    const still = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
    const s = svgEl('svg', { viewBox: '-170 -170 340 340', class: 'art', 'aria-hidden': 'true' }), g = svgEl('g', { transform: 'rotate(-24)' });
    s.append(svgEl('circle', { r: 160, class: 'glow' }), svgEl('circle', { r: 96, class: 'glow' }));
    for (const [rx, ry, dur, dots] of [[78, 30, 9, [[5, 'a', 0]]], [118, 46, 15, [[6, 'b', 0.1], [3.5, 'c', 0.55]]], [156, 61, 23, [[4.5, 'a', 0.2], [7, 'c', 0.62], [3, 'b', 0.85]]]]) {
      const d = `M ${-rx} 0 a ${rx} ${ry} 0 1 0 ${2 * rx} 0 a ${rx} ${ry} 0 1 0 ${-2 * rx} 0`;
      g.append(svgEl('path', { d, class: 'orb' }));
      for (const [r, cls, ph] of dots) {
        const c = svgEl('circle', { r, class: 'sat ' + cls });
        if (still) { c.setAttribute('cx', -rx * Math.cos(ph * 6.283)); c.setAttribute('cy', ry * Math.sin(ph * 6.283)); }
        else c.append(svgEl('animateMotion', { dur: dur + 's', repeatCount: 'indefinite', path: d, begin: (-ph * dur).toFixed(2) + 's' }));
        g.append(c);
      }
    }
    s.append(g, svgEl('circle', { r: 34, class: 'planet' }));
    return s;
  };
  // Anillo de progreso (escaneo y resumen).
  const RING_C = 2 * Math.PI * 52;
  const ring = (key, center) => {
    const s = svgEl('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }), defs = svgEl('defs', {}), lg = svgEl('linearGradient', { id: 'orb-g', x1: 0, y1: 0, x2: 1, y2: 1 });
    lg.append(svgEl('stop', { offset: '0', 'stop-color': '#c6f35e' }), svgEl('stop', { offset: '1', 'stop-color': '#7aa8ff' })); defs.append(lg);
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

  const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.root{--bg:#0a0b10;--p1:#12131a;--p2:#191b24;--p3:#232632;--line:rgba(255,255,255,.09);--line2:rgba(255,255,255,.17);--tx:#f1f2f6;--mut:#9a9eae;--acc:#c6f35e;--acc-ink:#131a02;--cy:#7aa8ff;--bad:#ff6b61;--ok:#5fd39a;
 font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--tx);-webkit-font-smoothing:antialiased}
.app{position:fixed;inset:0;z-index:2147483000;display:grid;grid-template-rows:auto 3px minmax(0,1fr);background:var(--bg)}
.app[hidden],.pill[hidden]{display:none}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--cy);outline-offset:2px}
.ic{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.num{font-variant-numeric:tabular-nums}
.top{display:flex;align-items:center;gap:12px;padding:10px 16px;background:var(--p1);border-bottom:1px solid var(--line);min-height:56px}
.brand{display:flex;align-items:center;gap:10px;background:none;border:0;padding:0;font-weight:700;font-size:15px;letter-spacing:-.01em}
.logo{width:30px;height:30px;border-radius:9px;background:var(--acc);color:var(--acc-ink);display:grid;place-items:center}
.me{display:flex;gap:8px;align-items:baseline;color:var(--mut);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.me b{color:var(--tx);font-weight:600}
.grow{flex:1;min-width:0}
.searchbox{position:relative;width:min(320px,34vw)}
.searchbox .ic{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--mut)}
.searchbox input{width:100%;height:36px;padding:0 10px 0 32px;border-radius:9px;border:1px solid var(--line);background:var(--bg)}
.searchbox input::placeholder{color:var(--mut)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:36px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:var(--p2);font-weight:600;font-size:13px;white-space:nowrap;transition:background .12s,border-color .12s}
.btn:hover{background:var(--p3);border-color:var(--line2)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn.sq{width:36px;padding:0}
.btn.pri{background:var(--acc);border-color:transparent;color:var(--acc-ink)}
.btn.pri:hover{background:#d6fa80}
.btn.bad{background:var(--bad);border-color:transparent;color:#240806}
.btn.bad:hover{background:#f77d75}
.btn.ghost{background:none}
.btn.lg{height:46px;padding:0 20px;font-size:15px;border-radius:11px}
.btn.sm{height:30px;padding:0 9px;font-size:12px;border-radius:7px}
.bar{background:var(--p1)}
.bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--acc),var(--cy));transition:width .3s}
.eyebrow{color:var(--cy);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em}
.hero h1{font-size:clamp(28px,4.6vw,46px);line-height:1.08;letter-spacing:-.03em;margin:12px 0 14px;font-weight:750}
.hero p{color:var(--mut);font-size:16px;max-width:60ch;margin:0}
.cta{display:flex;gap:10px;flex-wrap:wrap;margin:26px 0 34px;align-items:center}
.chip{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:99px;font-size:12px;font-weight:600;background:var(--p3);color:var(--mut)}
.chip.acc{background:rgba(198,243,94,.16);color:var(--acc)}
.chip.ok{background:rgba(132,208,122,.14);color:var(--ok)}
.points{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.point{padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--p1)}
.point b{display:block;margin-bottom:4px}
.point span{color:var(--mut);font-size:13px}
.center{overflow:auto;display:grid;place-items:center;padding:28px 20px}
.card{width:min(560px,100%);background:var(--p1);border:1px solid var(--line);border-radius:16px;padding:26px}
.big{font-size:64px;font-weight:750;letter-spacing:-.04em;line-height:1}
.sub{color:var(--mut);margin-top:6px;min-height:21px}
.meter{height:8px;border-radius:99px;background:var(--p3);overflow:hidden;margin:18px 0}
.meter i{display:block;height:100%;background:linear-gradient(90deg,var(--acc),var(--cy));width:0;transition:width .3s}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:10px;margin:18px 0}
.stat{background:var(--p2);border-radius:10px;padding:10px 12px}
.stat span{display:block;color:var(--mut);font-size:12px}
.stat b{font-size:18px}
.rowbtns{display:flex;gap:8px;flex-wrap:wrap}
.results{display:grid;grid-template-columns:268px minmax(0,1fr);min-height:0}
.side{overflow:auto;border-right:1px solid var(--line);background:var(--p1);padding:14px 12px;display:flex;flex-direction:column;gap:18px}
.side h4{margin:0 0 8px;font-size:11px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.08em}
.nav{display:flex;flex-direction:column;gap:2px}
.tab{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;padding:9px 10px;border:0;border-radius:9px;background:none;text-align:left;font-weight:600;color:var(--mut)}
.tab:hover{background:var(--p2);color:var(--tx)}
.tab.on{background:rgba(198,243,94,.14);color:var(--tx)}
.tab .n{font-size:12px;padding:1px 8px;border-radius:99px;background:var(--p3);color:var(--tx)}
.tab.on .n{background:var(--acc);color:var(--acc-ink)}
.tab.hot .n{background:var(--bad);color:#240806}
.opts>summary{display:none}
.opts>div{margin-bottom:18px}
.checks{display:flex;flex-direction:column;gap:6px}
.checks label{display:flex;align-items:center;gap:8px;cursor:pointer}
input[type=checkbox],input[type=radio]{accent-color:var(--acc);width:16px;height:16px;margin:0;cursor:pointer;flex:none}
.wrapbtns{display:flex;flex-wrap:wrap;gap:6px}
.meta{font-size:12px;color:var(--mut);display:grid;gap:3px}
.main{display:grid;grid-template-rows:auto minmax(0,1fr) auto;min-height:0}
.toolbar{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.toolbar label{display:flex;align-items:center;gap:8px;font-weight:600;cursor:pointer}
.toolbar .count{color:var(--mut)}
select{height:30px;border-radius:7px;border:1px solid var(--line);background:var(--p2);padding:0 8px}
.list{overflow:auto;padding:14px 16px 24px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:8px}
.row{display:grid;grid-template-columns:auto 44px minmax(0,1fr) auto auto;align-items:center;gap:11px;padding:9px 10px;border:1px solid var(--line);border-radius:12px;background:var(--p1);cursor:pointer;user-select:none;transition:border-color .12s,background .12s}
.row:hover{border-color:var(--line2);background:var(--p2)}
.row:has(.cb:checked){border-color:rgba(198,243,94,.55);background:rgba(198,243,94,.07)}
.av{position:relative;width:44px;height:44px;border-radius:50%;overflow:hidden;flex:none}
.av .ini{position:absolute;inset:0;display:grid;place-items:center;font-weight:700;font-size:17px;color:#fff}
.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.who{min-width:0;display:flex;flex-direction:column}
.uname{color:var(--tx);font-weight:650;text-decoration:none;display:inline-flex;align-items:center;gap:5px;max-width:100%;align-self:flex-start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.uname:hover{text-decoration:underline}
.vb{width:15px;height:15px;border-radius:50%;background:var(--cy);color:#07142e;display:inline-grid;place-items:center;flex:none}
.vb .ic{width:10px;height:10px;stroke-width:3.4}
.fname{color:var(--mut);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tags{display:flex;flex-direction:column;align-items:flex-end;gap:3px}
.tags .chip{font-size:11px;padding:1px 7px}
.starb{width:32px;height:32px;border-radius:8px;border:0;background:none;color:var(--mut);display:grid;place-items:center}
.starb:hover{background:var(--p3);color:var(--acc)}
.starb.on{color:var(--acc)}
.starb.on .ic{fill:currentColor}
.note{padding:11px 13px;border-radius:11px;font-size:13px;margin-bottom:12px;border:1px solid var(--line);background:var(--p1);color:var(--mut)}
.note.warn{border-color:rgba(242,102,93,.4);background:rgba(242,102,93,.09);color:#f8b4ae}
.note b{color:#f8b4ae}
.names{max-height:132px;overflow:auto;font-size:12px;overflow-wrap:anywhere;color:var(--tx)}
.empty{display:grid;place-items:center;text-align:center;color:var(--mut);padding:60px 20px;max-width:52ch;margin:0 auto}
.action{display:flex;align-items:center;gap:10px;padding:10px 16px;border-top:1px solid var(--line);background:var(--p1);flex-wrap:wrap}
.action[hidden]{display:none}
.action small{color:var(--mut)}
.queue{display:grid;grid-template-columns:minmax(300px,420px) minmax(0,1fr);min-height:0}
.qhead{padding:22px;border-right:1px solid var(--line);background:var(--p1);overflow:auto}
.qhead h2{margin:0 0 14px;font-size:18px}
.qlog{overflow:auto;padding:14px 18px}
.log{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:9px}
.log:nth-child(odd){background:var(--p1)}
.log .dot{width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none}
.log.fail .dot{background:var(--bad)}
.log.fail{color:#f8b4ae}
.log.skip .dot{background:var(--mut)}
.log.skip{color:var(--mut)}
button.stat{border:1px solid transparent;text-align:left;width:100%;transition:border-color .12s,background .12s}
button.stat:hover{background:var(--p3)}
button.stat.on{border-color:var(--acc);background:rgba(198,243,94,.1)}
.log.pend .dot{background:none;border:2px solid var(--warn,#f0b54a)}
.log.pend{color:var(--tx)}
.qlog[data-f=ok] .log:not(.ok),.qlog[data-f=fail] .log:not(.fail),.qlog[data-f=skip] .log:not(.skip),.qlog[data-f=pend] .log:not(.pend){display:none}
.log a{color:inherit;font-weight:650}
.log .i{margin-left:auto;color:var(--mut);font-size:12px}
.layer{position:fixed;inset:0;z-index:2147483200;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.62);backdrop-filter:blur(4px)}
.modal{width:min(640px,100%);max-height:min(88vh,860px);display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:var(--p1);border:1px solid var(--line2);border-radius:16px;box-shadow:0 30px 80px rgba(0,0,0,.5)}
.modal.sm{width:min(460px,100%)}
.mhead{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 6px}
.mhead h3{margin:0;font-size:18px}
.mbody{overflow:auto;padding:10px 18px 16px;display:grid;gap:14px;align-content:start}
.mbody p{margin:0;color:var(--mut)}
.mbody .note{margin:0}
.mfoot{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--line)}
.sec{border:1px solid var(--line);border-radius:12px;padding:12px;display:grid;gap:8px}
.sec h4{margin:0;font-size:11px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.08em}
.field{display:grid;grid-template-columns:minmax(0,1fr) 92px 70px;align-items:center;gap:8px}
.field input{height:32px;border-radius:7px;border:1px solid var(--line);background:var(--bg);padding:0 8px;width:100%;text-align:right}
.field small{color:var(--mut);font-size:12px}
.seg{display:flex;gap:6px;flex-wrap:wrap}
.seg .btn.on{background:rgba(198,243,94,.16);border-color:rgba(198,243,94,.5);color:var(--acc)}
textarea{width:100%;min-height:74px;border-radius:9px;border:1px solid var(--line);background:var(--bg);padding:8px 10px;resize:vertical}
.toasts{position:fixed;right:16px;bottom:16px;z-index:2147483400;display:flex;flex-direction:column;gap:8px;max-width:min(400px,calc(100vw - 32px))}
.root.min .toasts{bottom:138px}
.toast{display:flex;gap:10px;align-items:flex-start;padding:11px 12px 11px 14px;border-radius:11px;background:var(--p3);border:1px solid var(--line2);box-shadow:0 12px 30px rgba(0,0,0,.4);font-weight:550;animation:in .18s ease-out}
.toast button{margin-left:auto;background:none;border:0;padding:2px;color:var(--mut);display:grid}
.toast.ok{border-color:rgba(132,208,122,.5)}.toast.warn{border-color:rgba(240,181,74,.65)}.toast.err{border-color:rgba(242,102,93,.7);color:#fbc4bf}
@keyframes in{from{opacity:0;transform:translateY(6px)}}
.pill{position:fixed;right:16px;bottom:84px;z-index:2147483000;height:42px;padding:0 14px;border-radius:99px;border:0;background:var(--acc);color:var(--acc-ink);font-weight:700;display:inline-flex;gap:8px;align-items:center;box-shadow:0 10px 30px rgba(0,0,0,.4)}
.ic .fill{fill:currentColor;stroke:none}
.logo .ic{width:21px;height:21px;stroke-width:1.7}
.pill .ic{width:19px;height:19px;stroke-width:1.8}
.credit{margin-top:26px;font-size:12px;color:var(--mut)}
.credit b{color:var(--tx)}
.abc{display:flex;gap:3px;overflow-x:auto;padding:7px 16px;border-bottom:1px solid var(--line);scrollbar-width:thin}
.abc[hidden]{display:none}
.abc button{min-width:28px;height:26px;padding:0 7px;border-radius:7px;border:0;background:none;color:var(--mut);font-weight:650;font-size:12px;flex:none}
.abc button:hover{background:var(--p2);color:var(--tx)}
.abc button.on{background:var(--acc);color:var(--acc-ink)}
.ghd{grid-column:1/-1;position:sticky;top:-14px;z-index:1;display:flex;align-items:baseline;gap:8px;padding:12px 2px 5px;background:var(--bg);font-weight:750;font-size:13px;color:var(--acc)}
.ghd small{color:var(--mut);font-weight:600;font-size:12px}
.empty .btn{margin-top:14px}
.home{overflow:auto;display:grid;place-items:center;padding:32px 24px}
.hero{max-width:1060px;width:100%;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(240px,.8fr);gap:28px 44px;align-items:center}
.hero>.steps,.hero>.credit{grid-column:1/-1}
.art{width:100%;max-width:380px;height:auto;justify-self:center;overflow:visible}
.art .glow{fill:rgba(198,243,94,.045)}
.art .orb{fill:none;stroke:var(--line2);stroke-width:1.2}
.art .planet{fill:var(--acc)}
.art .sat.a{fill:var(--acc)}.art .sat.b{fill:var(--cy)}.art .sat.c{fill:#fff;opacity:.8}
.steps{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
.steps li{display:flex;gap:12px;align-items:flex-start;padding:14px;border:1px solid var(--line);border-radius:14px;background:var(--p1)}
.steps i{flex:none;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:rgba(198,243,94,.14);color:var(--acc);font-style:normal;font-weight:750;font-size:13px}
.steps b{display:block;margin-bottom:2px}
.steps span{color:var(--mut);font-size:13px}
.hero .credit{margin-top:4px}
.ring{position:relative;width:176px;height:176px;flex:none}
.ring svg{width:100%;height:100%;transform:rotate(-90deg)}
.ring circle{fill:none;stroke-width:9}
.ring .rt{stroke:var(--p3)}
.ring .rp{stroke-linecap:round;transition:stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)}
.ringc{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;text-align:center;gap:2px}
.ringc b{font-size:40px;font-weight:750;letter-spacing:-.04em;line-height:1}
.ringc span{font-size:11px;color:var(--mut);max-width:96px;line-height:1.25}
.card.scan{text-align:center}
.card.scan .ring{margin:14px auto 12px}
.card.scan .stats{text-align:left}
.card.scan .rowbtns{justify-content:center}
.toolbar[hidden]{display:none}
.sum{max-width:1000px;margin:0 auto;display:grid;gap:14px}
.sumtop{display:flex;gap:30px;align-items:center;padding:26px;border:1px solid var(--line);border-radius:18px;background:radial-gradient(560px 260px at 0 0,rgba(198,243,94,.09),transparent 70%),var(--p1);animation:in .35s ease-out both}
.sumtop h2{margin:0 0 8px;font-size:26px;letter-spacing:-.025em;line-height:1.15}
.sumtop p{margin:0 0 18px;color:var(--mut);font-size:15px;max-width:54ch}
.kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.kpi{display:grid;gap:2px;text-align:left;padding:16px 18px;border:1px solid var(--line);border-radius:14px;background:var(--p1);transition:transform .15s,border-color .15s,background .15s;animation:in .35s ease-out both}
.kpi:hover{transform:translateY(-2px);border-color:var(--line2);background:var(--p2)}
.kpi b{font-size:32px;font-weight:750;letter-spacing:-.03em;line-height:1.1;color:var(--mut)}
.kpi span{font-weight:650}
.kpi small{color:var(--mut);font-size:12px}
.kpi.hot b{color:var(--bad)}.kpi.good b{color:var(--ok)}.kpi.acc b{color:var(--tx)}
@media (max-width:860px){
 .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
 .hero{grid-template-columns:1fr;gap:20px}.art{max-width:200px;order:-1}
 .sumtop{flex-direction:column;text-align:center;padding:20px}.sumtop .rowbtns{justify-content:center}.sumtop p{margin-inline:auto}
 .results{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}
 .side{border-right:0;border-bottom:1px solid var(--line);padding:8px 10px;gap:8px;max-height:46vh}
 .side h4{display:none}
 .nav{flex-direction:row;overflow:auto}.tab{width:auto;white-space:nowrap}
 .opts>summary{display:block;cursor:pointer;font-weight:600;color:var(--mut);padding:4px 2px}
 .opts>div{margin:10px 0 0}
 .queue{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}.qhead{border-right:0;border-bottom:1px solid var(--line)}
 .me,.brand span{display:none}.searchbox{width:auto;flex:1}
 .grid{grid-template-columns:1fr}.big{font-size:48px}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;

  /* ───────────── montaje ───────────── */
  const host = h('div', { id: 'orbita-host' });
  const shadow = host.attachShadow({ mode: 'open' });
  try { const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); shadow.adoptedStyleSheets = [sheet]; } catch { shadow.append(h('style', null, CSS)); }
  const app = h('div', { class: 'app', hidden: true }), layer = h('div'), toasts = h('div', { class: 'toasts' });
  const pill = h('button', { class: 'pill', hidden: true, onclick: () => show() }, logo(), APP);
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
  });
  function show() { if (visible) return; visible = true; app.hidden = false; pill.hidden = true; root.classList.remove('min'); prevOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden'; }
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

  /* ───────────── vistas ───────────── */
  function renderAll() {
    R = {}; io?.disconnect(); root.lang = S.lang;
    const view = S.view === 'home' ? homeView() : S.view === 'queue' && S.job ? queueView() : S.job?.type === 'scan' ? scanView() : resultsView();
    app.replaceChildren(topBar(), h('div', { class: 'bar' }, R.bar = h('i')), view);
    if (S.view === 'results' && !S.job) refreshResults();
    renderStatus();
  }
  async function goHome() {
    if (jobActive()) {
      if (!(await confirmDlg(t('leaveQ'), t('leaveD'), { danger: true, ok: t('stop') }))) return;
      if (jobActive()) { cancelJob(S.job); S.job.exit = true; return; }
    }
    S.job = null; S.view = 'home'; renderAll();
  }
  // Contadores de la cabecera: los del perfil en el momento del escaneo, descontando a quienes has dejado de seguir desde entonces.
  const meText = () => { const gone = S.scan && S.scan.uid === S.me.id ? doneRead(S.scan.uid, S.scan.at).length : 0; return `${nf(S.me.followers)} ${t('followers')} · ${nf(Math.max(0, S.me.following - gone))} ${t('following')}`; };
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
      btn('sq', '', openSettings, 'sliders', { title: t('settings'), 'aria-label': t('settings') }),
      btn('sq ghost', '', hide, 'x', { title: t('close'), 'aria-label': t('close') }));
  }
  function homeView() {
    return h('main', { class: 'home' }, h('div', { class: 'hero' },
      h('div', null,
        h('span', { class: 'eyebrow' }, t('eyebrow')), h('h1', null, t('title')), h('p', null, t('desc')),
        h('div', { class: 'cta' }, btn('pri lg', t('scan'), runScan, 'search'), S.cached && btn('lg', t('loadLast', fmtDate(S.cached.at)), loadCached))),
      orbitArt(),
      h('ol', { class: 'steps' }, [1, 2, 3].map(i => h('li', null, h('i', { class: 'num' }, String(i)), h('div', null, h('b', null, t('s' + i)), h('span', null, t('s' + i + 'd')))))),
      credit()));
  }
  const meter = key => h('div', { class: 'meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, R[key] = h('i'));
  const setMeter = (el, pct) => { el.style.width = pct + '%'; el.parentNode.setAttribute('aria-valuenow', String(Math.round(pct))); };
  function scanView() {
    const job = S.job;
    const stat = (label, key) => h('div', { class: 'stat' }, h('span', null, label), R[key] = h('b', { class: 'num' }, '0'));
    return h('main', { class: 'center' }, h('div', { class: 'card scan' },
      h('span', { class: 'eyebrow' }, t('scanning')),
      ring('ring', R.big = h('b', { class: 'num', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, '0%')),
      R.sub = h('div', { class: 'sub' }, t('phF')),
      h('div', { class: 'stats' }, stat(t('loadedF'), 'sF'), stat(t('loadedG'), 'sG'), stat(t('foundNon'), 'sN')),
      R.eta = h('div', { class: 'sub' }, t('etaCalc')),
      h('div', { class: 'rowbtns', style: { marginTop: '16px' } },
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
      R.qBig.textContent = `${nf(job.done)} / ${nf(job.total)}`; setMeter(R.qMeter, pct);
      R.qOk.textContent = nf(job.ok); R.qFail.textContent = nf(job.fail); R.qSkip.textContent = nf(job.skip); R.qPend.textContent = nf(job.total - job.done);
      if (!job.finished) {
        const rem = job.total - job.done;
        R.qSub.textContent = waitTxt || t('qRunning');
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
    const pending = fin ? job.list.slice(job.done) : [];
    const retryable = fin && !['blocked', 'session', 'account', 'busy', 'storage', 'limit'].includes(job.reason);
    R.qLog = h('div', { class: 'qlog' }); if (job.filter) R.qLog.dataset.f = job.filter;
    const view = h('main', { class: 'queue' }, h('section', { class: 'qhead' },
      h('h2', null, fin ? t(why[0]) : t('qRunning')), R.qBig = h('div', { class: 'big num', style: { fontSize: '46px' } }, ''),
      meter('qMeter'),
      h('div', { class: 'stats' }, stat(t('ok'), 'qOk', 'ok'), stat(t('failed'), 'qFail', 'fail'), stat(t('skipped'), 'qSkip', 'skip'), stat(t('pending'), 'qPend', 'pend')),
      R.qSub = h('div', { class: 'sub' }, fin && why[1] ? t(why[1], fmtDur(blockedLeft())) : ''), R.qEta = h('div', { class: 'sub num' }, fin ? `${t('today')}: ${dailyCount()} / ${S.cfg.maxPerDay}` : ''),
      !fin && h('div', { class: 'note', style: { margin: '14px 0 0' } }, t('pauseHint', S.cfg.unfollowPauseEvery, fmtDur(S.cfg.unfollowPause))),
      fin && pending.length > 0 && h('div', { class: 'note', style: { margin: '14px 0 0' } }, t('pendHint', nf(pending.length))),
      h('div', { class: 'rowbtns', style: { marginTop: '16px' } }, fin
        ? [btn('pri', t('back'), () => { S.job = null; S.view = S.scan ? 'results' : 'home'; renderAll(); }, 'back'),
          retryable && pending.length > 0 && btn('', t('cont', nf(pending.length)), () => runUnfollow(pending, job.opt), 'play'),
          retryable && failed.length > 0 && btn('', t('retry', failed.length), () => runUnfollow(failed, job.opt), 'refresh'),
          pending.length > 0 && btn('ghost', t('copyPend'), () => exportList(pending, 'copy'), 'copy')]
        : [R.pause = btn('', t('pause'), () => { job.paused = !job.paused; renderStatus(); }, 'pause'), btn('ghost', t('stop'), () => { job.cancelled = true; }, 'stop')])), R.qLog);
    job.log.forEach(addLog);
    // al terminar, las cuentas que se quedaron sin procesar aparecen arriba del registro
    for (let i = pending.length - 1; i >= 0; i--) { const u = pending[i]; R.qLog.prepend(h('div', { class: 'log pend' }, h('i', { class: 'dot' }), h('span', null, t('lPend'), ' ', h('a', { href: profileUrl(u), target: '_blank', rel: 'noreferrer noopener' }, '@' + u.username)), h('span', { class: 'i num' }, `${job.done + i + 1}/${job.total}`))); }
    return view;
  }
  function addLog(e) {
    if (!R.qLog) return;
    const label = e.status === 'ok' ? t('lOk') : e.status === 'fail' ? t('lFail') : t('lSkip');
    R.qLog.prepend(h('div', { class: 'log ' + e.status, title: e.status === 'fail' ? e.detail : '' }, h('i', { class: 'dot' }),
      h('span', null, label, ' ', h('a', { href: profileUrl(e.user), target: '_blank', rel: 'noreferrer noopener' }, '@' + e.user.username), e.status === 'skip' && ` · ${e.detail}`),
      h('span', { class: 'i num' }, `${e.n}/${S.job.total}`)));
  }

  // Resumen: lo primero que se ve tras un escaneo.
  function summaryView() {
    const c = S.cats, sc = S.scan, fol = sc.following.length, non = c.non.length, back = fol - non, pct = fol ? Math.round(back / fol * 100) : 0;
    const kpi = (id, n, label, hint, cls, i) => h('button', { type: 'button', class: 'kpi ' + (n ? cls : ''), style: { animationDelay: i * 45 + 'ms' }, onclick: () => setTab(id) }, countUp(h('b', { class: 'num' }, ''), n), h('span', null, label), h('small', null, hint));
    const nonShown = c.non.filter(u => !isWhite(u)).length, full = sc.complete;
    const view = h('div', { class: 'sum' },
      h('section', { class: 'sumtop' },
        ring('sumRing', [h('b', { class: 'num' }, pct + '%'), h('span', null, t('sumBackL'))]),
        h('div', null, h('h2', null, t('sumTitle')), h('p', null, t('sumLine', nf(fol), nf(back), nf(non))),
          h('div', { class: 'rowbtns' }, btn('pri', `${t('sumSee')} (${nf(nonShown)})`, () => setTab('non'), 'userx', { disabled: !nonShown }), btn('', t('rescan'), runScan, 'refresh')))),
      h('div', { class: 'kpis' },
        kpi('non', nonShown, t('tNon'), t('kNon'), 'hot', 0), kpi('lost', c.lost.length, t('tLost'), t('kLost'), 'hot', 1), kpi('gained', c.gained.length, t('tGained'), t('kGained'), 'good', 2),
        full && kpi('fans', c.fans.length, t('tFans'), t('kFans'), 'acc', 3), full && kpi('mutual', c.mutual.length, t('tMutual'), t('kMutual'), 'acc', 4), kpi('white', c.white.length, t('tWhite'), t('kWhite'), 'acc', 5)));
    const el = R.sumRing; requestAnimationFrame(() => requestAnimationFrame(() => setRing(el, pct)));
    return view;
  }
  function resultsView() {
    return h('main', { class: 'results' }, R.side = h('aside', { class: 'side' }),
      h('section', { class: 'main' }, h('div', null, R.toolbar = h('div', { class: 'toolbar' }), R.abc = h('div', { class: 'abc', role: 'group', 'aria-label': t('initials'), hidden: true })), R.list = h('div', { class: 'list' }), R.action = h('div', { class: 'action' })));
  }
  function refreshResults(keep) { renderSide(); renderList(keep); renderToolbar(); renderAction(); }
  function setTab(id) { if (S.tab === id) return; S.tab = id; S.initial = null; S.selected.clear(); lastId = null; refreshResults(); }
  // Barra de iniciales: solo las que existen en la lista actual, con símbolos y números al principio.
  function renderAbc() {
    if (!R.abc) return;
    const left = R.abc.scrollLeft; R.abc.hidden = INI.length < 2; if (R.abc.hidden) return;
    const chip = (g, label, n) => h('button', { type: 'button', class: S.initial === g ? 'on' : '', 'aria-pressed': String(S.initial === g), title: `${g ? groupLabel(g) : label} · ${t('nAccounts', nf(n))}`, onclick: () => { S.initial = g; lastId = null; renderList(); updateSel(); } }, label);
    R.abc.replaceChildren(chip(null, t('allIni'), TOTAL), ...INI.map(([g, n]) => chip(g, g, n)));
    R.abc.scrollLeft = left;
  }
  function renderSide() {
    if (!R.side) return;
    const c = S.cats, f = S.filters, sc = S.scan;
    const count = id => id === 'non' ? c.non.filter(u => !isWhite(u)).length : (c[id] || []).length;
    const chk = (key, label) => h('label', null, h('input', { type: 'checkbox', checked: f[key], onchange: e => { f[key] = e.target.checked; savePrefs(); S.selected.clear(); renderList(); renderToolbar(); renderAction(); } }), label);
    const quick = (label, test) => btn('sm', label, () => { for (const u of V) if (test(u)) S.selected.add(u.id); syncChecks(); updateSel(); });
    const invert = btn('sm', t('invert'), () => { for (const u of V) S.selected.has(u.id) ? S.selected.delete(u.id) : S.selected.add(u.id); syncChecks(); updateSel(); });
    const wide = !window.matchMedia('(max-width:860px)').matches;
    R.side.replaceChildren(
      h('div', null, h('h4', null, t('lists')), h('nav', { class: 'nav', 'aria-label': t('lists') }, TABS.map(([id, key]) => h('button', { type: 'button', class: 'tab' + (S.tab === id ? ' on' : '') + (id === 'lost' && c.lost.length ? ' hot' : ''), 'aria-current': S.tab === id ? 'page' : null, onclick: () => setTab(id) }, h('span', null, t(key)), id !== 'sum' && h('span', { class: 'n num' }, nf(count(id))))))),
      h('details', { class: 'opts', open: wide }, h('summary', null, t('options')),
        h('div', null, h('h4', null, t('show')), h('div', { class: 'checks' }, chk('verified', t('fVerified')), chk('private', t('fPrivate')), chk('nopic', t('fNoPic')))),
        h('div', null, h('h4', null, t('quick')), h('div', { class: 'wrapbtns' }, quick(t('fVerified'), u => u.ver), quick(t('fPrivate'), u => u.priv), quick(t('fNoPic'), noPic), invert)),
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
  const updateSel = () => { renderToolbar(); renderAction(); };
  const syncChecks = () => { for (const cb of R.list?.querySelectorAll('input.cb') || []) cb.checked = S.selected.has(cb.dataset.id); };

  function avatar(u) {
    let hash = 0; for (const ch of u.username) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const box = h('span', { class: 'av' }, h('span', { class: 'ini', style: { background: `hsl(${hash % 360} 38% 30%)` } }, (/[a-z0-9]/i.exec(u.username)?.[0] || '?').toUpperCase()));
    if (okPic(u.pic)) { const img = h('img', { alt: '', loading: 'lazy', decoding: 'async' }); img.onerror = () => img.remove(); img.src = u.pic; box.append(img); } // solo fotos del CDN de Instagram
    return box;
  }
  function row(u) {
    const white = isWhite(u), tags = [];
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
    if (sc && !sc.complete) notes.push(h('div', { class: 'note warn' }, t('wPartial')));
    if (sc && !sc.reliable) notes.push(h('div', { class: 'note warn' }, sc.why === 'mass' ? t('wMass', nf(sc.missing)) : sc.why === 'nocounts' ? t('wNoCounts') : t('wShort', nf(sc.followers.length), nf(sc.me?.followers ?? 0))));
    if (sc && sc.complete && sc.followingShort && (S.tab === 'fans' || S.tab === 'mutual')) notes.push(h('div', { class: 'note' }, t('wFollowingShort', nf(sc.following.length), nf(sc.me?.following ?? 0))));
    if (sc && Date.now() - sc.at > STALE_SCAN && S.tab !== 'white') notes.push(h('div', { class: 'note' }, t('wStale', fmtDate(sc.at))));
    if (S.tab === 'lost' && V.length) notes.push(h('div', { class: 'note' }, t('hLost')));
    if (S.tab === 'gained' && V.length && sc?.prevAt) notes.push(h('div', { class: 'note' }, t('hGained', fmtDate(sc.prevAt))));
    if (S.tab === 'sum' && sc) { box.replaceChildren(...notes, summaryView()); box.scrollTop = 0; return; }
    if (!V.length) {
      const first = sc && !sc.prevAt, total = (S.cats[S.tab] || []).length;
      const shortG = sc && !sc.complete && (S.tab === 'fans' || S.tab === 'mutual');
      const key = total ? 'eFilter' : shortG ? 'eShort' : S.tab === 'lost' ? (first ? 'eLostFirst' : 'eLost') : S.tab === 'gained' ? (first ? 'eGainedFirst' : 'eGained') : { non: 'eNon', fans: 'eFans', mutual: 'eMutual', white: 'eWhite' }[S.tab];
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
        if (grouped && g !== lastG) { lastG = g; frag.append(h('div', { class: 'ghd', role: 'heading', 'aria-level': '3' }, groupLabel(g), h('small', { class: 'num' }, nf(gCount.get(g))))); }
        frag.append(row(u));
      }
      grid.append(frag);
    };
    box.replaceChildren(...notes, grid, sentinel);
    do more(); while (shown < Math.min(target, V.length));
    box.scrollTop = top;
    io = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; more(); io.unobserve(sentinel); if (shown < V.length) io.observe(sentinel); }, { root: box, rootMargin: '700px' });
    if (shown < V.length) io.observe(sentinel);
  }

  /* ───────────── exportar ───────────── */
  function download(blob, name) { const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name }); shadow.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); }
  async function exportList(list, fmt) {
    const name = `orbita-${S.tab}-${today()}`;
    if (fmt === 'copy') {
      const text = list.map(u => u.username).join('\n');
      try { await navigator.clipboard.writeText(text); } catch { const ta = h('textarea', { value: text }); shadow.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      return toast(t('copied', nf(list.length)), 'ok');
    }
    const known = !!S.scan && S.scan.complete;
    const rows = list.map(u => ({ id: pasted(u) ? '' : u.id, username: u.username, full_name: u.full_name, is_verified: u.ver, is_private: u.priv, you_follow: S.scan ? S.idx.gIds.has(u.id) : null, follows_you: known ? S.idx.fIds.has(u.id) : null, lost_at: u.at ? new Date(u.at).toISOString() : null, profile_url: 'https://www.instagram.com' + profileUrl(u) }));
    if (fmt === 'json') return download(new Blob([JSON.stringify({ list: S.tab, scanned_at: S.scan ? new Date(S.scan.at).toISOString() : null, users: rows }, null, 2)], { type: 'application/json' }), name + '.json');
    const cell = v => { const s = v == null ? '' : String(v); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'; };
    const cols = Object.keys(rows[0] || { id: 1, username: 1 });
    download(new Blob(['﻿' + cols.join(',') + '\r\n' + rows.map(r => cols.map(c => cell(r[c])).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), name + '.csv');
  }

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
        S.cached = null; S.lostLog = []; S.scan = null; S.me = null; S.job = null; S.selected.clear(); S.view = 'home'; derive(); renderAll(); toast(t('dataDone'), 'ok');
      } catch { toast(t('historyDeleteFailed'), 'err'); }
      finally { S.confirming = false; }
    })));
    refreshWl(); sync();
    const about = credit(); about.style.marginTop = '0';
    openModal(t('sTitle'), [presets, group('gScan'), group('gUnf'), wl, data, about], close => [btn('', t('cancel'), () => close(false)), btn('pri', t('save'), () => { S.cfg = clampCfg({ ...draft }); const ok = ls.set(K.cfg, S.cfg); close(true); toast(t(ok ? 'saved' : 'storeFail'), ok ? 'ok' : 'err'); renderAction(); })]);
  }

  /* ───────────── arranque ───────────── */
  setWhitelist(readWhite(), false);
  document.body.append(host); renderAll(); show();
  window.__ORBITA__ = { version: VERSION, show, hide }; // sin exponer el estado: solo mostrar y ocultar
  console.log(`%c ${APP} %c v${VERSION} · created by ${AUTHOR} `, 'background:#c6f35e;color:#131a02;font-weight:700;border-radius:4px 0 0 4px;padding:2px 0', 'background:#191b24;color:#f1f2f6;border-radius:0 4px 4px 0;padding:2px 0');
  (async () => {
    const uid = api.uid(), epoch = S.historyEpoch;
    if (!uid) return;
    try {
      const { scan } = await idb.read(uid);
      if (scan?.uid === uid && uid === api.uid() && epoch === S.historyEpoch && S.view === 'home') {
        S.cached = { at: scan.at }; renderAll();
      }
    } catch { toast(t('historyUnavailable'), 'warn'); }
  })();
})();
