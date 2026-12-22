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
