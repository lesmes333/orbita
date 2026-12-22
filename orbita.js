/* Órbita v4.0 — created by Luisber.
   Pegar en la consola estando en https://www.instagram.com (con sesión iniciada).
   Sin dependencias, sin peticiones a terceros. Todo se guarda en este navegador. */
(() => {
  'use strict';
  const VERSION = '4.0.0', APP = 'Órbita', AUTHOR = 'Luisber';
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
          const scan = store.get('scan:' + uid), lost = store.get('lost:' + uid), rev = store.get('rev:' + uid), hist = store.get('hist:' + uid);
          return () => {
            const snapshot = scan.result, log = lost.result ?? [], version = rev.result ?? 0;
            if (snapshot && (snapshot.uid !== uid || !Number.isFinite(snapshot.at) || !Array.isArray(snapshot.followers) || !Array.isArray(snapshot.following)
                || (snapshot.gained != null && !Array.isArray(snapshot.gained)))) throw new Error('Escaneo guardado inválido');
            if (!Array.isArray(log) || !Number.isSafeInteger(version) || version < 0) throw new Error('Historial guardado inválido');
            // Una fila suelta inválida de una versión anterior se descarta; no inutiliza el historial entero.
            if (snapshot) { snapshot.followers = snapshot.followers.filter(validScanUser); snapshot.following = snapshot.following.filter(validScanUser); }
            return { scan: snapshot, lost: log.filter(validScanUser), rev: version, hist: (Array.isArray(hist.result) ? hist.result : []).filter(p => p && Number.isFinite(p.at) && Number.isFinite(p.f)) };
          };
        });
      },
      save(uid, expected, scan, lost, hist, guard, signal) {
        return run('readwrite', store => {
          const revision = store.get('rev:' + uid);
          let saved = false;
          revision.onsuccess = () => {
            if ((revision.result || 0) !== expected || !guard()) return;
            store.put(scan, 'scan:' + uid);
            store.put(lost, 'lost:' + uid);
            store.put(hist, 'hist:' + uid);
            store.delete('part:' + uid);
            store.put(expected + 1, 'rev:' + uid);
            saved = true;
          };
          return () => saved;
        }, signal);
      },
      // Escaneo a medias: permite continuar tras un corte, una recarga o una cancelación.
      getPart(uid) { return run('readonly', store => { const r = store.get('part:' + uid); return () => r.result; }); },
      setPart(uid, part) { return run('readwrite', store => { if (part) store.put(part, 'part:' + uid); else store.delete('part:' + uid); return () => undefined; }); },
      clear(uid) {
        return run('readwrite', store => {
          const revision = store.get('rev:' + uid);
          revision.onsuccess = () => {
            store.delete('scan:' + uid);
            store.delete('lost:' + uid);
            store.delete('hist:' + uid);
            store.delete('part:' + uid);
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
      tLeft: 'Dejaste de seguir', kLeft: 'Con Órbita', eLeft: 'Aquí se apuntan las cuentas que dejes de seguir con Órbita, con su fecha.',
      sumHead: '%s de las %s cuentas que sigues te siguen de vuelta', sample: 'Cada punto es una cuenta. Se muestra una parte; pulsa una para verla en su lista.',
      evo: 'Tus seguidores en el tiempo', evoNone: 'Vuelve a escanear otro día y aquí verás cómo cambian tus seguidores.', evoUp: '%s más que en el primer escaneo', evoDown: '%s menos que en el primer escaneo', evoSame: 'Igual que en el primer escaneo',
      chg: 'Qué ha cambiado', chgFirst: 'Es tu primer escaneo. En el próximo verás quién llega y quién se va.', chgIn: 'han llegado', chgOut: 'se han ido', chgNoIn: 'Nadie nuevo desde el escaneo anterior', chgNoOut: 'Nadie se ha ido', more: 'y %s más',
      partGo: 'Continuar escaneo (%s %)', partT: 'Tienes un escaneo a medias. Puedes continuarlo hasta 3 horas después de empezarlo.',
      savedQ: 'Quedan %s cuentas en la cola', savedQD: 'Se comprobarán otra vez antes de dejar de seguirlas.', savedGo: 'Continuar la cola', savedDrop: 'Descartar', savedDropped: 'Cola descartada',
      wOffline: 'Sin conexión. Continúa sola cuando vuelva internet', wNet: 'Fallo de red. Reintento en %s',
      first: 'Elegir las primeras', firstToday: 'Las de hoy (%s)', still: 'Aún las sigues', themeL: 'Usar tema claro', themeD: 'Usar tema oscuro', now: 'Ahora', nowU: 'Ahora: @%s',
      help: 'Atajos de teclado', hkSearch: 'Buscar', hkTabs: 'Cambiar de lista', hkAll: 'Marcar o desmarcar todo', hkEsc: 'Quitar la selección o cerrar una ventana', hkShift: 'Marcar un tramo entero', hkHelp: 'Ver esta ayuda', hkClick: 'clic', hkMaj: 'Mayús',
      historyUnavailable: 'No se pudo leer el historial. Los resultados de este escaneo solo estarán en esta pestaña.',
      historyDeleteFailed: 'No se pudo confirmar el borrado del historial. Vuelve a intentarlo.',
      historyChanged: 'El historial ha cambiado. Inicia un nuevo escaneo para comparar con la base actual.',
      title: '¿Quién sigue en tu órbita?',
      desc: 'Escanea tu Instagram y mira quién no te sigue, quién se ha ido y quién acaba de llegar. Todo se queda en este navegador.',
      credit: 'Creado por',
      scan: 'Iniciar escaneo', rescan: 'Nuevo escaneo', loadLast: 'Ver último escaneo · %s', demo: 'Modo demo · datos ficticios', home: 'Inicio',
      tSum: 'Resumen', sumBackL: 'te siguen de vuelta', sumSee: 'Ver quién no te sigue',
      kNon: 'Las sigues y no te siguen', kFans: 'Te siguen y tú no', kMutual: 'Os seguís mutuamente', kWhite: 'Cuentas protegidas',
      s1: 'Escanea', s1d: 'Órbita lee tus seguidores y seguidos. Tarda unos minutos.', s2: 'Revisa', s2d: 'Mira quién no te sigue, quién se fue y quién es nuevo.', s3: 'Decide', s3d: 'Protege a quien quieras y deja de seguir al resto, con pausas de seguridad.',
      tNon: 'No te siguen', tLost: 'Te dejaron de seguir', tGained: 'Nuevos seguidores', tFans: 'No sigues de vuelta', tMutual: 'Mutuos', tWhite: 'Lista blanca',
      search: 'Buscar usuario o nombre…', settings: 'Ajustes', close: 'Ocultar', lang: 'Cambiar idioma', dismiss: 'Cerrar aviso', dismissOk: 'Entendido', sort: 'Orden', options: 'Filtros y opciones',
      followers: 'seguidores', following: 'seguidos',
      show: 'Mostrar', fVerified: 'Verificadas', fPrivate: 'Privadas', fNoPic: 'Sin foto',
      quick: 'Selección rápida', lists: 'Listas', lastScan: 'Escaneo', prevScan: 'Comparado con', firstScan: 'primer escaneo',
      sortAz: 'Usuario A → Z', sortZa: 'Usuario Z → A', sortNaz: 'Nombre A → Z', sortNza: 'Nombre Z → A', sortDef: 'Orden de Instagram', grpSym: 'Símbolos', grpNum: 'Números', allIni: 'Todo', initials: 'Filtrar por inicial', invert: 'Invertir', nAccounts: '%s cuentas', clearFilters: 'Quitar búsqueda y filtros',
      selAllN: 'Seleccionar las %s', selN: '%s seleccionadas', hiddenSel: '%s más ocultas por la búsqueda o los filtros (no se incluyen)', selUser: 'Seleccionar @%s',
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
      tLeft: 'You unfollowed', kLeft: 'With Órbita', eLeft: 'Accounts you unfollow with Órbita are logged here with their date.',
      sumHead: '%s of the %s accounts you follow follow you back', sample: 'Each dot is an account. Only some are shown; click one to find it in its list.',
      evo: 'Your followers over time', evoNone: 'Scan again another day to see how your followers change.', evoUp: '%s more than in the first scan', evoDown: '%s fewer than in the first scan', evoSame: 'Same as in the first scan',
      chg: 'What has changed', chgFirst: 'This is your first scan. The next one will show who arrives and who leaves.', chgIn: 'arrived', chgOut: 'left', chgNoIn: 'Nobody new since the previous scan', chgNoOut: 'Nobody left', more: 'and %s more',
      partGo: 'Continue scan (%s%)', partT: 'You have an unfinished scan. You can continue it up to 3 hours after it started.',
      savedQ: '%s accounts left in the queue', savedQD: 'They will be checked again before being unfollowed.', savedGo: 'Continue the queue', savedDrop: 'Discard', savedDropped: 'Queue discarded',
      wOffline: 'No connection. Resumes by itself when you are back online', wNet: 'Network error. Retrying in %s',
      first: 'Pick the first', firstToday: 'Today’s (%s)', still: 'You still follow', themeL: 'Use light theme', themeD: 'Use dark theme', now: 'Now', nowU: 'Now: @%s',
      help: 'Keyboard shortcuts', hkSearch: 'Search', hkTabs: 'Switch list', hkAll: 'Select or deselect all', hkEsc: 'Clear the selection or close a dialog', hkShift: 'Select a whole range', hkHelp: 'Show this help', hkClick: 'click', hkMaj: 'Shift',
      historyUnavailable: 'Could not read the history. Results from this scan will only be available in this tab.',
      historyDeleteFailed: 'Could not confirm deletion of the history. Please try again.',
      historyChanged: 'The history has changed. Start a new scan to compare against the current baseline.',
      title: 'Who is still in your orbit?',
      desc: 'Scan your Instagram to see who does not follow you back, who left and who just arrived. Everything stays in this browser.',
      credit: 'Created by',
      scan: 'Start scan', rescan: 'New scan', loadLast: 'View last scan · %s', demo: 'Demo mode · fake data', home: 'Home',
      tSum: 'Summary', sumBackL: 'follow you back', sumSee: 'See who doesn’t follow back',
      kNon: 'You follow them, they don’t follow you', kFans: 'They follow you, you don’t', kMutual: 'You follow each other', kWhite: 'Protected accounts',
      s1: 'Scan', s1d: 'Órbita reads your followers and following. It takes a few minutes.', s2: 'Review', s2d: 'See who doesn’t follow back, who left and who is new.', s3: 'Decide', s3d: 'Protect whoever you want and unfollow the rest, with safety pauses.',
      tNon: 'Don’t follow back', tLost: 'Unfollowed you', tGained: 'New followers', tFans: 'You don’t follow back', tMutual: 'Mutuals', tWhite: 'Whitelist',
      search: 'Search username or name…', settings: 'Settings', close: 'Hide', lang: 'Switch language', dismiss: 'Dismiss', dismissOk: 'Got it', sort: 'Sort', options: 'Filters and options',
      followers: 'followers', following: 'following',
      show: 'Show', fVerified: 'Verified', fPrivate: 'Private', fNoPic: 'No picture',
      quick: 'Quick select', lists: 'Lists', lastScan: 'Scan', prevScan: 'Compared with', firstScan: 'first scan',
      sortAz: 'Username A → Z', sortZa: 'Username Z → A', sortNaz: 'Name A → Z', sortNza: 'Name Z → A', sortDef: 'Instagram order', grpSym: 'Symbols', grpNum: 'Numbers', allIni: 'All', initials: 'Filter by initial', invert: 'Invert', nAccounts: '%s accounts', clearFilters: 'Clear search and filters',
      selAllN: 'Select all %s', selN: '%s selected', hiddenSel: '%s more hidden by the search or filters (not included)', selUser: 'Select @%s',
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

  const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.root{--bg:#1c23ab;--p1:#161b8d;--p2:#2a33c4;--p3:#3842da;--line:#313ac2;--line2:#6a73f2;--tx:#fff;--mut:#c5cbff;--acc:#ffd23f;--acc2:#ffe07a;--acc-ink:#12155c;--acc-tx:#ffd23f;--cy:#8af0e0;--bad:#ff6b4a;--bad-tx:#ffcabd;--ok:#7ff0c3;--on:#12155c;--shade:rgba(12,15,82,.72);
 --c-sum:#fff;--c-non:#ff6b4a;--c-lost:#ff9fd6;--c-gained:#7ff0c3;--c-fans:#8ecbff;--c-mutual:#ffd23f;--c-white:#fff1c9;--c-left:#cbb0ff;--display:"Orbita Display","Segoe UI Variable Display",system-ui,sans-serif;color-scheme:dark;
 font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--tx);-webkit-font-smoothing:antialiased}
.app{position:fixed;inset:0;z-index:2147483000;display:grid;grid-template-rows:auto 3px minmax(0,1fr);background:var(--bg)}
.app[hidden],.pill[hidden]{display:none}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--cy);outline-offset:2px}
.ic{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.num{font-variant-numeric:tabular-nums}
.top{display:flex;align-items:center;gap:10px;padding:10px 18px;background:var(--p1);min-height:62px}
.brand{display:flex;align-items:center;background:none;border:0;padding:4px 0}
.me{display:flex;gap:8px;align-items:baseline;color:var(--mut);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.me b{color:var(--tx);font-weight:600}
.grow{flex:1;min-width:0}
.searchbox{position:relative;width:min(320px,34vw)}
.searchbox .ic{position:absolute;left:13px;top:50%;transform:translateY(-50%);color:var(--mut)}
.searchbox input{width:100%;height:38px;padding:0 14px 0 36px;border-radius:99px;border:1px solid transparent;background:var(--bg)}
.searchbox input::placeholder{color:var(--mut)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:38px;padding:0 16px;border-radius:99px;border:1px solid transparent;background:var(--p2);font-weight:650;font-size:13px;white-space:nowrap;transition:background .12s,transform .12s}
.btn:hover{background:var(--p3)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn.sq{width:38px;padding:0}
.btn.pri{background:var(--acc);border-color:transparent;color:var(--acc-ink)}
.btn.pri:hover{background:var(--acc2)}
.btn.bad{background:var(--bad);border-color:transparent;color:#12155c}
.btn.bad:hover{background:#ff8468}
.btn.ghost{background:none}
.btn.lg{height:52px;padding:0 26px;font-size:16px}
.btn.sm{height:32px;padding:0 12px;font-size:12.5px}
.bar{background:var(--p1)}
.bar i{display:block;height:100%;width:0;background:var(--acc);transition:width .3s}
.cta{display:flex;gap:10px;flex-wrap:wrap;margin:30px 0 20px;align-items:center}
.chip{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:99px;font-size:12px;font-weight:600;background:var(--p3);color:var(--mut)}
.chip.acc{background:color-mix(in srgb,var(--acc) 16%,transparent);color:var(--acc-tx)}
.chip.ok{background:color-mix(in srgb,var(--ok) 14%,transparent);color:var(--ok)}
.rowbtns{display:flex;gap:8px;flex-wrap:wrap}
.results{display:grid;grid-template-columns:268px minmax(0,1fr);min-height:0}
.side{overflow:auto;background:var(--p1);padding:6px 14px 18px;display:flex;flex-direction:column;gap:20px}
.side h4{margin:0 0 8px;font-size:11px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.08em}
.nav{display:flex;flex-direction:column;gap:3px}
.opts>summary{display:none}
.opts>div{margin-bottom:18px}
.checks{display:flex;flex-direction:column;gap:6px}
.checks label{display:flex;align-items:center;gap:8px;cursor:pointer}
input[type=checkbox],input[type=radio]{accent-color:var(--acc);width:16px;height:16px;margin:0;cursor:pointer;flex:none}
.wrapbtns{display:flex;flex-wrap:wrap;gap:6px}
.meta{font-size:12px;color:var(--mut);display:grid;gap:3px}
.main{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto;min-height:0}
.toolbar{display:flex;align-items:center;gap:10px;padding:14px 20px 8px;flex-wrap:wrap}
.toolbar label{display:flex;align-items:center;gap:8px;font-weight:600;cursor:pointer}
.toolbar .count{color:var(--mut)}
select{height:32px;border-radius:99px;border:0;background:var(--p2);padding:0 12px}
.list{overflow:auto;padding:14px 20px 28px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:8px}
.row{display:grid;grid-template-columns:auto 46px minmax(0,1fr) auto auto;align-items:center;gap:12px;padding:10px 12px 10px 14px;border:2px solid transparent;border-radius:18px;background:var(--p1);cursor:pointer;user-select:none;content-visibility:auto;contain-intrinsic-size:auto 70px}
.row:hover{background:var(--p2)}
.row:has(.cb:checked){border-color:var(--acc);background:var(--p2)}
.av{position:relative;width:46px;height:46px;border-radius:50%;overflow:hidden;flex:none}
.av .ini{position:absolute;inset:0;display:grid;place-items:center;font-weight:700;font-size:17px;color:#fff}
.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.who{min-width:0;display:flex;flex-direction:column}
.uname{color:var(--tx);font-weight:650;text-decoration:none;display:inline-flex;align-items:center;gap:5px;max-width:100%;align-self:flex-start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.uname:hover{text-decoration:underline}
.vb{width:15px;height:15px;border-radius:50%;background:var(--cy);color:#12155c;display:inline-grid;place-items:center;flex:none}
.vb .ic{width:10px;height:10px;stroke-width:3.4}
.fname{color:var(--mut);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tags{display:flex;flex-direction:column;align-items:flex-end;gap:3px}
.tags .chip{font-size:11px;padding:1px 7px}
.starb{width:32px;height:32px;border-radius:8px;border:0;background:none;color:var(--mut);display:grid;place-items:center}
.starb:hover{background:var(--p3);color:var(--acc-tx)}
.starb.on{color:var(--acc-tx)}
.starb.on .ic{fill:currentColor}
.note{padding:12px 16px;border-radius:16px;font-size:13px;margin-bottom:12px;border:0;background:var(--p1);color:var(--mut)}
.note.warn{background:color-mix(in srgb,var(--bad) 24%,var(--p1));color:var(--bad-tx)}
.note b{color:var(--bad-tx)}
.names{max-height:132px;overflow:auto;font-size:12px;overflow-wrap:anywhere;color:var(--tx)}
.empty{display:grid;place-items:center;text-align:center;color:var(--mut);padding:60px 20px;max-width:52ch;margin:0 auto}
.action{display:flex;align-items:center;gap:10px;padding:12px 20px;background:var(--p1);flex-wrap:wrap}
.action[hidden]{display:none}
.action small{color:var(--mut)}
.qlog{overflow:auto;padding:14px 18px}
.log{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:9px}
.log:nth-child(odd){background:var(--p1)}
.log .dot{width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none}
.log.fail .dot{background:var(--bad)}
.log.fail{color:var(--bad-tx)}
.log.skip .dot{background:var(--mut)}
.log.skip{color:var(--mut)}
.log.pend .dot{background:none;border:2px solid var(--warn,#f0b54a)}
.log.pend{color:var(--tx)}
.qlog[data-f=ok] .log:not(.ok),.qlog[data-f=fail] .log:not(.fail),.qlog[data-f=skip] .log:not(.skip),.qlog[data-f=pend] .log:not(.pend){display:none}
.log a{color:inherit;font-weight:650;text-decoration:none}
.log a:hover{text-decoration:underline}
.log .i{margin-left:auto;color:var(--mut);font-size:12px}
.layer{position:fixed;inset:0;z-index:2147483200;display:grid;place-items:center;padding:16px;background:var(--shade);backdrop-filter:blur(4px)}
.modal{width:min(640px,100%);max-height:min(88vh,860px);display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:var(--p1);border-radius:26px;box-shadow:0 30px 80px rgba(6,8,60,.5)}
.modal.sm{width:min(460px,100%)}
.mhead{display:flex;align-items:center;justify-content:space-between;padding:20px 20px 6px 26px}
.mhead h3{margin:0;font:700 19px/1.2 var(--display);letter-spacing:-.02em}
.mbody{overflow:auto;padding:10px 26px 18px;display:grid;gap:14px;align-content:start}
.mbody p{margin:0;color:var(--mut)}
.mbody .note{margin:0;background:var(--bg)}
.mfoot{display:flex;justify-content:flex-end;gap:8px;padding:14px 22px 20px}
.sec{border-radius:18px;padding:16px;display:grid;gap:10px;background:var(--bg)}
.sec h4{margin:0;font-size:11px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.08em}
.field{display:grid;grid-template-columns:minmax(0,1fr) 92px 70px;align-items:center;gap:8px}
.field input{height:34px;border-radius:10px;border:1px solid var(--line);background:var(--p1);padding:0 10px;width:100%;text-align:right}
.field small{color:var(--mut);font-size:12px}
.seg{display:flex;gap:6px;flex-wrap:wrap}
.seg .btn.on{background:var(--acc);color:var(--acc-ink)}
textarea{width:100%;min-height:74px;border-radius:14px;border:1px solid var(--line);background:var(--p1);padding:10px 12px;resize:vertical}
.toasts{position:fixed;left:50%;transform:translateX(-50%);bottom:76px;width:max-content;z-index:2147483400;display:flex;flex-direction:column;gap:8px;max-width:min(400px,calc(100vw - 32px))}
.root.min .toasts{left:auto;right:16px;transform:none;bottom:138px}
.toast{display:flex;gap:10px;align-items:flex-start;padding:12px 14px 12px 18px;border-radius:18px;background:var(--tx);color:var(--bg);box-shadow:0 12px 30px rgba(6,8,60,.4);font-weight:600;animation:in .18s ease-out}
.toast button{margin-left:auto;background:none;border:0;padding:2px;color:inherit;display:grid}
@keyframes in{from{opacity:0;transform:translateY(6px)}}
.pill{position:fixed;right:16px;bottom:84px;z-index:2147483000;height:46px;padding:0 18px;border-radius:99px;border:0;background:#1c23ab;color:#fff;display:inline-flex;align-items:center;box-shadow:0 10px 30px rgba(6,8,60,.45)}
.ic .fill{fill:currentColor;stroke:none}
.credit{margin-top:26px;font-size:12px;color:var(--mut)}
.credit b{color:var(--tx)}
.abc{display:flex;gap:3px;overflow-x:auto;padding:4px 18px 10px;scrollbar-width:thin}
.abc[hidden]{display:none}
.abc button{min-width:30px;height:28px;padding:0 8px;border-radius:99px;border:0;background:none;color:var(--mut);font-weight:650;font-size:12px;flex:none}
.abc button:hover{background:var(--p2);color:var(--tx)}
.abc button.on{background:var(--rel);color:var(--on)}
.ghd{grid-column:1/-1;position:sticky;top:-14px;z-index:1;display:flex;align-items:baseline;gap:9px;padding:14px 4px 6px;background:var(--bg);font:700 14px/1.3 var(--display);color:var(--rel)}
.ghd small{color:var(--mut);font-weight:600;font-size:12px}
.empty .btn{margin-top:14px}
.ring{position:relative;width:176px;height:176px;flex:none}
.ring svg{width:100%;height:100%;transform:rotate(-90deg)}
.ring circle{fill:none;stroke-width:9}
.ring .rt{stroke:var(--p3)}
.ring .rp{stroke-linecap:round;transition:stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)}
.ringc{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;text-align:center;gap:2px}
.ringc b{font-size:40px;font-weight:750;letter-spacing:-.04em;line-height:1}
.ringc span{font-size:11px;color:var(--mut);max-width:96px;line-height:1.25}
.toolbar[hidden]{display:none}
.root[data-th=light]{--bg:#dde4ff;--p1:#fff;--p2:#eaeeff;--p3:#cbd5ff;--line:#c3cdfb;--line2:#8794ee;--tx:#12176b;--mut:#4a52a0;--acc:#ffc928;--acc2:#ffd75e;--acc-tx:#12176b;--cy:#1c23ab;--bad-tx:#a32c10;--ok:#0b7f5a;--on:#fff;--shade:rgba(18,23,107,.5);--c-sum:#12176b;--c-non:#d43e1d;--c-lost:#c2338f;--c-gained:#0b7f5a;--c-fans:#1f6fd1;--c-mutual:#a06c00;--c-white:#7a6a2f;--c-left:#6d45c9;color-scheme:light}
.root[data-th=light] .btn.bad{color:#fff;background:#c43627}.root[data-th=light] .btn.bad:hover{background:#ab2a1c}
.app:focus{outline:none}
.app{background:var(--bg)}
.dot{width:12px;height:12px;border-radius:50%;background:linear-gradient(120deg,var(--rel,var(--mut)) 56%,color-mix(in srgb,var(--rel,var(--mut)) 76%,#b3104c) 56%);flex:none;display:inline-block}
/* mapa */
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes pop{from{opacity:0;transform:translate(-50%,-50%) scale(.2)}}
.om{position:relative;width:100%;aspect-ratio:1;container-type:inline-size}
.omr,.omi{width:0;height:0;animation:spin var(--d) linear infinite}
.omr{position:absolute;left:50%;top:50%}
.omi{animation-direction:reverse}
.omt{position:absolute;width:calc(var(--r)*2cqw);height:calc(var(--r)*2cqw);transform:translate(-50%,-50%);border-radius:50%;background:color-mix(in srgb,var(--line2) 17%,transparent);box-shadow:inset 0 0 0 2px color-mix(in srgb,var(--rel) 60%,transparent)}
.oms{position:absolute;transform:rotate(var(--a)) translateX(calc(var(--r)*1cqw)) rotate(calc(var(--a)*-1))}
.omb{position:absolute;display:block;width:calc(var(--s)*1cqw);height:calc(var(--s)*1cqw);border-radius:50%;transform:translate(-50%,-50%);background:var(--rel);animation:pop .5s cubic-bezier(.2,1.3,.4,1) backwards;transition:transform .2s;box-shadow:0 0 0 2px var(--bg),0 0 0 calc(2px + .3cqw) var(--rel)}
.omb.plain{box-shadow:none;background:linear-gradient(120deg,var(--rel) 56%,color-mix(in srgb,var(--rel) 76%,#b3104c) 56%)}
.omb .av{width:100%;height:100%;display:block}
.omb .ini{font-size:calc(var(--s)*.42cqw)}
.omb b{position:absolute;left:50%;top:calc(100% + 8px);transform:translateX(-50%);padding:3px 9px;border-radius:7px;background:var(--tx);color:var(--bg);font-size:12px;font-weight:600;white-space:nowrap;display:none;pointer-events:none}
.om:not(.live) .omb{cursor:pointer}
.om:not(.live):hover .omr,.om:not(.live):hover .omi{animation-play-state:paused}
.om:not(.live) .oms:hover{z-index:3}
.om:not(.live) .omb:hover{transform:translate(-50%,-50%) scale(1.35)}
.omb:hover b{display:block}
.omb.now{transform:translate(-50%,-50%) scale(1.3);box-shadow:0 0 0 3px var(--bg),0 0 0 7px var(--acc)}
.omb.away{transition:transform .65s cubic-bezier(.5,0,.9,.4),opacity .65s ease-in;transform:translate(-50%,-50%) translateY(-34cqw) scale(.3);opacity:0}
.omb.stay{transition:opacity .5s;opacity:.25}
.omc{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
.omc .ring{width:30cqw;height:30cqw}
.omc .ring circle{stroke-width:8}
.omc .rt{fill:var(--p1);stroke:var(--p3)}
.omc .ringc b{font:700 5.9cqw/1 var(--display);letter-spacing:-.04em}
.omc .ringc span{font-size:max(10px,2.3cqw);max-width:19cqw}
.sun{width:18cqw;height:18cqw;border-radius:50%;background:linear-gradient(120deg,var(--acc) 56%,#e8a51c 56%)}
.avs{display:flex;flex:none}
.avs .av{width:34px;height:34px;border:2px solid var(--p1);margin-left:-10px}
.avs .av:first-child{margin-left:0}
.avs .ini{font-size:13px}
/* inicio */
.home{position:relative;overflow:hidden auto;display:grid}
.hero{position:relative;width:100%;max-width:1500px;margin:0 auto;min-height:100%;padding:clamp(28px,6vh,72px) clamp(22px,5vw,84px) 28px;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:1fr auto auto;gap:26px;align-items:center}
.hero>.steps,.hero>.credit{grid-column:1/-1}
.hero h1{font:700 clamp(33px,4.3vw,66px)/1.06 var(--display);letter-spacing:-.045em;margin:0 0 22px;text-wrap:balance}
.hero p{color:var(--mut);font-size:18px;line-height:1.5;max-width:44ch;margin:0}
.hero p.hint{font-size:13px;margin:-8px 0 16px}
.heroR{position:absolute;z-index:0;width:min(82vh,52vw);right:clamp(-90px,-3vw,0px);top:47%;transform:translateY(-50%)}
.legend{margin-top:34px;position:relative;z-index:1;display:flex;gap:8px 22px;flex-wrap:wrap;font-size:14px;font-weight:600}
.legend span{display:flex;align-items:center;gap:7px}
.legend i{width:14px;height:14px;border-radius:50%}
.steps{position:relative;z-index:1;list-style:none;margin:0;padding:22px 26px;border-radius:26px;background:var(--p1);display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:18px 32px}
.steps li{display:flex;gap:13px;align-items:flex-start}
.steps i{flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:var(--acc);color:var(--acc-ink);font:700 13px/1 var(--display)}
.steps b{display:block;margin-bottom:2px}
.steps span{color:var(--mut);font-size:13px}
.hero .credit{margin:0;position:relative;z-index:1}
.resume{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 16px;border-radius:20px;background:var(--p1)}
.resume b,.resume .grow span{display:block}
.resume .grow{min-width:170px}
.resume .grow span{color:var(--mut);font-size:13px}
/* escaneo */
.scanv{overflow:auto;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(280px,.75fr);gap:28px 56px;align-items:center;align-content:center;padding:24px clamp(20px,5vw,72px)}
.scanv .om{max-width:min(720px,calc(100vh - 120px));justify-self:center}
.scani h2,.qhead h2,.sysx h2{font:700 clamp(21px,2.05vw,31px)/1.16 var(--display);letter-spacing:-.035em;margin:0;text-wrap:balance}
.scani p{margin:8px 0 0;color:var(--mut);min-height:21px}
.stats{display:grid;margin:22px 0}
.stat{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border:0;border-bottom:1px solid var(--line);background:none;text-align:left;width:100%}
.stat>span{display:flex;align-items:center;gap:9px;color:var(--mut)}
.stat b{font:700 17px/1.2 var(--display);letter-spacing:-.03em}
/* cola */
.queue{display:grid;grid-template-columns:minmax(330px,440px) minmax(0,1fr);min-height:0}
.qhead{padding:20px 26px;background:var(--p1);overflow:auto}
.qhead .om{--bg:var(--p1)}
.qhead h2{font-size:21px}
.qmap{max-width:320px;margin:0 auto 10px;overflow:visible}
.qmap .omc .ring{width:42cqw;height:42cqw}
.qmap .omc .ringc b{font-size:11cqw}
.qmap .omc .ringc span{font-size:max(12px,5cqw)}
.qhead .stats{margin:14px 0;grid-template-columns:1fr 1fr;gap:6px}
.qhead .stat{padding:10px 14px;border-radius:14px;background:var(--bg);border:2px solid transparent}
.qhead .stat:hover{background:var(--p2)}
.qhead .stat.on{border-color:var(--acc)}
.sub{color:var(--mut);margin-top:6px;min-height:21px}
.log .av{width:30px;height:30px}
.log .av .ini{font-size:12px}
/* listas */
.tab{display:flex;align-items:center;gap:11px;width:100%;padding:10px 14px;border:0;border-radius:99px;background:none;text-align:left;font-weight:620;color:var(--tx)}
.tab:hover{background:var(--p2)}
.tab.on{background:var(--rel);color:var(--on)}
.tab .n{font-size:13px;color:var(--tx)}
.side h4,.sec h4{text-transform:none;letter-spacing:0;font-size:13px}
.results .ghd,.results .starb:hover{color:var(--rel)}
.starb.on{color:var(--c-white)}
.toolbar .btn.sm{height:32px}select{height:32px}
/* resumen */
.sum{max-width:1180px;margin:0 auto;display:grid;gap:34px;padding:10px clamp(0px,1.5vw,20px) 20px}
.sys{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(320px,.9fr);gap:28px 52px;align-items:center}
.sys figure{margin:0;width:100%;max-width:600px}
.sys figcaption{text-align:center;color:var(--mut);font-size:12px;margin-top:4px}
.rels{display:grid;margin:20px 0 24px}
.rel{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:13px;align-items:center;padding:12px 10px 16px;border:0;background:none;text-align:left;border-radius:14px 14px 4px 4px}
.rel:hover{background:var(--p2)}
.rel span b{display:block;font-weight:650}
.rel small{color:var(--mut);font-size:12.5px}
.rel .n{font:700 23px/1 var(--display);letter-spacing:-.04em}
.barw{position:absolute;left:0;right:0;bottom:0;height:4px;border-radius:9px;background:linear-gradient(90deg,var(--rel) calc(var(--w)*100%),var(--line) 0)}
.low{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px}
.panel{background:var(--p1);border-radius:26px;padding:24px 26px;min-width:0}
.panel h3{margin:0;font:700 17px/1.2 var(--display);letter-spacing:-.03em}
.panel p{margin:4px 0 0;color:var(--mut)}
.chg{display:flex;align-items:center;gap:14px;width:100%;margin-top:12px;padding:11px 14px;border:0;border-radius:18px;background:var(--bg);text-align:left}
.chg:hover{background:var(--p2)}
.chg>span:last-child{min-width:0}
.chg b,.chg small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.chg b span{color:var(--rel)}
.chg small{color:var(--mut)}
.chg .avs .av{border-color:var(--bg)}
.plot{position:relative;height:150px;margin:14px 6px 30px;touch-action:pan-y}
.plot svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.el{fill:none;stroke:var(--c-fans);stroke-width:2.5;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.ea{fill:var(--c-fans);opacity:.13}
.mk{position:absolute;width:12px;height:12px;border-radius:50%;background:var(--c-fans);border:3px solid var(--p1);transform:translate(-50%,-50%);box-sizing:content-box;pointer-events:none}
.tip{position:absolute;top:calc(100% + 7px);font-size:12px;color:var(--mut);white-space:nowrap;pointer-events:none}
.tip b{color:var(--tx);font-size:14px}
.hk{display:flex;justify-content:space-between;align-items:center;gap:16px}
.hk>span:first-child{order:1;display:flex;gap:5px;align-items:center}
kbd{font:600 12px/1 system-ui,sans-serif;padding:6px 9px;border-radius:7px;background:var(--p3);border-bottom:2px solid var(--line2)}
.wm{display:flex;align-items:flex-end;gap:2px;font-family:var(--display);font-weight:700;font-size:21px;line-height:1;letter-spacing:-.03em}
.mark{width:27px;height:27px;margin-right:-5px;display:block;flex:none;overflow:visible;margin-bottom:-1px}
.mark .mo{fill:none;stroke:var(--acc);stroke-width:4.6}
.mark .ma{fill:none;stroke:var(--bad);stroke-width:3.6;stroke-linecap:round}
.btn:active{transform:scale(.97)}
.tab.on .n{color:var(--on)}
.tab.on .dot{background:var(--on)}
.sec .note{background:var(--p1)}
.toast.err{background:var(--bad);color:#12155c}
.pill .wm{font-size:17px}
.pill .mark{width:22px;height:22px}
.heroL{position:relative;z-index:1;max-width:min(560px,46vw)}
.poster{position:relative}
.poster .big{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.poster .bo{fill:none;stroke:var(--p3);stroke-width:7}
.poster .ba{fill:none;stroke:var(--bad);stroke-width:7;stroke-linecap:round}
.poster .om{width:84%;margin:8%}
.qhead .note{background:var(--bg)}
@media (max-width:860px){
 .results{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}
 .side{border-right:0;border-bottom:1px solid var(--line);padding:8px 10px;gap:8px;max-height:46vh}
 .side h4{display:none}
 .nav{flex-direction:row;overflow:auto}.tab{width:auto;white-space:nowrap}
 .opts>summary{display:block;cursor:pointer;font-weight:600;color:var(--mut);padding:4px 2px}
 .opts>div{margin:10px 0 0}
 .queue{grid-template-columns:1fr;grid-template-rows:auto auto;overflow:auto}.qhead,.qlog{overflow:visible}.qhead{border-right:0;border-bottom:1px solid var(--line)}.qmap{max-width:230px}
 .hero,.scanv,.sys,.low{grid-template-columns:minmax(0,1fr)}.hero{grid-template-rows:auto;gap:22px}.heroL{max-width:none}.heroR{position:relative;order:-1;justify-self:center;width:min(300px,76vw);right:auto;top:auto;transform:none}.scanv{align-content:start}.scanv .om{max-width:min(420px,52vh)}.sys figure{max-width:440px;justify-self:center}.sum{gap:26px}
 .me,.wm span,.keysb,.top>.chip{display:none}.top{gap:8px;padding:10px 12px}.searchbox{width:auto;flex:1}
 .grid{grid-template-columns:minmax(0,1fr)}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

  /* ───────────── montaje ───────────── */
  // Tipografía de los títulos: Unbounded (The Unbounded Project Authors, licencia SIL OFL 1.1), recortada a los caracteres que se usan.
  // Va dentro del script y se carga desde memoria: no se pide nada a ningún servidor.
  try { const face = new FontFace('Orbita Display', Uint8Array.from(atob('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'), c => c.charCodeAt(0)), { weight: '700' }); document.fonts.add(face); face.load().catch(() => {}); } catch { /* se usa la del sistema */ }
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
      h('button', { class: 'brand', onclick: goHome, title: `${APP} · ${t('home')}`, 'aria-label': `${APP} · ${t('home')}` }, wordmark()),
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
    const map = orbitMap(h('span', { class: 'sun' }), [{ k: 'mutual', r: 20, s: 6, d: 46, n: 7 }, { k: 'fans', r: 32, s: 5, d: 74, n: 9, off: 14 }, { k: 'non', r: 45, s: 7, d: 110, n: 11, off: 31 }], { live: true });
    const big = svgEl('svg', { viewBox: '0 0 100 100', class: 'big', 'aria-hidden': 'true' }); big.append(svgEl('circle', { cx: 50, cy: 50, r: 45.5, class: 'bo' }), svgEl('path', { d: 'M72 .5L81 -5.3', class: 'ba' })); // el sistema entero es la Ó de la marca
    for (const [k, slots] of [['mutual', [0, 1, 3, 4, 6]], ['fans', [0, 2, 3, 6, 8]], ['non', [0, 1, 4, 5, 8]]]) slots.forEach((i, n) => map.put(k, i, {}, { delay: n * 70 }));
    return h('main', { class: 'home' }, h('div', { class: 'hero' },
      h('div', { class: 'heroL' },
        h('h1', null, t('title')), h('p', null, t('desc')),
        h('div', { class: 'cta' }, S.part && btn('pri lg', t('partGo', S.part.pct), () => runScan({ resume: true }), 'play'), btn((S.part ? '' : 'pri ') + 'lg', t('scan'), runScan, 'search'), S.cached && btn('lg', t('loadLast', fmtDate(S.cached.at)), loadCached)),
        S.part && h('p', { class: 'hint' }, t('partT')), pendingBanners(), h('div', { class: 'legend' }, [['mutual', 'tMutual'], ['fans', 'tFans'], ['non', 'tNon']].map(([k, l]) => h('span', null, h('i', { class: 'dot', style: { '--rel': `var(--c-${k})` } }), t(l))))),
      h('div', { class: 'heroR' }, h('div', { class: 'poster' }, big, map)),
      h('ol', { class: 'steps' }, [1, 2, 3].map(i => h('li', null, h('i', { class: 'num' }, String(i)), h('div', null, h('b', null, t('s' + i)), h('span', null, t('s' + i + 'd')))))),
      credit()));
  }
  function scanView() {
    const job = S.job;
    const stat = (label, key, k) => h('div', { class: 'stat', style: { '--rel': `var(--c-${k})` } }, h('span', null, h('i', { class: 'dot' }), label), R[key] = h('b', { class: 'num' }, '0'));
    const center = ring('ring', R.big = h('b', { class: 'num', role: 'progressbar', 'aria-label': t('scanning'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, '0%'));
    R.scanMap = orbitMap(center, [{ k: 'mutual', r: 21, s: 7, d: 70, n: 10 }, { k: 'fans', r: 32, s: 6.6, d: 110, n: 15, off: 9 }, { k: 'non', r: 43.5, s: 7, d: 160, n: 19, off: 4 }], { live: true });
    return h('main', { class: 'scanv' }, R.scanMap, h('div', { class: 'scani' },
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
    const chip = (g, label, n) => h('button', { type: 'button', class: S.initial === g ? 'on' : '', 'aria-pressed': String(S.initial === g), title: `${g ? groupLabel(g) : label} · ${t('nAccounts', nf(n))}`, onclick: () => { S.initial = g; lastId = null; renderList(); updateSel(); } }, label);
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
    const rows = list.map(u => ({ id: pasted(u) ? '' : u.id, username: u.username, full_name: u.full_name, is_verified: u.ver, is_private: u.priv, you_follow: S.scan ? S.idx.gIds.has(u.id) : null, follows_you: known ? S.idx.fIds.has(u.id) : null, [S.tab === 'left' ? 'unfollowed_at' : 'lost_at']: u.at ? new Date(u.at).toISOString() : null, profile_url: 'https://www.instagram.com' + profileUrl(u) }));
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
        S.cached = null; S.part = null; S.lostLog = []; S.hist = []; S.scan = null; S.me = null; S.job = null; S.selected.clear(); S.view = 'home'; derive(); renderAll(); toast(t('dataDone'), 'ok');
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
  console.log(`%c ${APP} %c v${VERSION} · created by ${AUTHOR} `, 'background:#ffd23f;color:#12155c;font-weight:700;border-radius:4px 0 0 4px;padding:2px 0', 'background:#1c23ab;color:#fff;border-radius:0 4px 4px 0;padding:2px 0');
  (async () => {
    const uid = api.uid(), epoch = S.historyEpoch;
    if (!uid) return;
    try {
      const part = await idb.getPart(uid).catch(() => null); if (partOk(part, uid) && epoch === S.historyEpoch && S.view === 'home') { S.part = { at: part.at, pct: part.pct || 0 }; renderAll(); }
      const { scan } = await idb.read(uid);
      if (scan?.uid === uid && uid === api.uid() && epoch === S.historyEpoch && S.view === 'home') {
        S.cached = { at: scan.at }; renderAll();
      }
    } catch { toast(t('historyUnavailable'), 'warn'); }
  })();
})();
