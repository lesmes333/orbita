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

