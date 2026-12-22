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

