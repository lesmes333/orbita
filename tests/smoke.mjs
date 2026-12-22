// Recorre Órbita de punta a punta con la demo (datos ficticios, sin tocar Instagram).
// Uso: npm install && npx playwright install chromium && npm test
// Con SHOTS=carpeta guarda además capturas de cada pantalla.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const server = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([\\/]|\.\.)+/, '');
    res.setHeader('content-type', TYPES[extname(path)] || 'text/plain'); res.end(await readFile(join(ROOT, path)));
  } catch { res.statusCode = 404; res.end(); }
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}/demo.html`;
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const browser = await chromium.launch();
const errors = [];
let passed = 0, failed = 0;
async function open(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'es-ES', ...o });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.goto(url);
  return page;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png') }); };
const btn = (page, name) => page.getByRole('button', { name });
const scan = async page => { await btn(page, 'Iniciar escaneo').click(); await page.locator('.sys').waitFor({ timeout: 30000 }); };
const tab = (page, name) => page.locator('.tab', { hasText: name });
const count = async (page, name) => Number(await tab(page, name).locator('.n').innerText());
const queue = [];
const test = (name, fn, o) => queue.push(() => run(name, fn, o));
async function run(name, fn, o) {
  const page = await open(o);
  try { await fn(page); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.log('FALLO ' + name + '\n' + e.message); await shot(page, 'fallo-' + failed); }
  await page.context().close();
}

test('escaneo completo y resumen', async page => {
  await page.waitForTimeout(900); await shot(page, '1-inicio');
  await btn(page, 'Iniciar escaneo').click();
  await page.waitForTimeout(750); await shot(page, '2-escaneo');
  await page.locator('.sys').waitFor({ timeout: 30000 });
  assert.equal(await count(page, 'No te siguen'), 60); assert.equal(await count(page, 'Mutuos'), 140); assert.equal(await count(page, 'No sigues de vuelta'), 120);
  assert.ok(await count(page, 'Te dejaron de seguir') >= 3); assert.ok(await count(page, 'Nuevos seguidores') > 0);
  assert.equal(await page.locator('.plot').count(), 1);
  await page.waitForTimeout(1600); await shot(page, '3-resumen');
  await page.locator('.list').evaluate(e => e.scrollTo(0, 9999)); await page.waitForTimeout(200); await shot(page, '4-resumen-abajo');
  await page.locator('.list').evaluate(e => e.scrollTo(0, 0));
  await page.locator('.om').hover(); // al pasar el ratón el mapa se detiene y se puede pulsar una cuenta
  const name = (await page.locator('.omb b').last().innerText()).slice(1);
  await page.locator('.omb').last().click();
  assert.equal(await page.locator('.searchbox input').inputValue(), name); assert.equal(await page.locator('.row').count(), 1);
});

test('cancelar un escaneo y continuarlo', async page => {
  await btn(page, 'Iniciar escaneo').click();
  await page.waitForFunction(() => parseInt(document.querySelector('#orbita-host').shadowRoot.querySelector('.scani .stat b')?.textContent) >= 100);
  await btn(page, 'Cancelar').click();
  await btn(page, /Continuar escaneo/).waitFor();
  await page.reload(); // también sobrevive a una recarga
  await btn(page, /Continuar escaneo/).click();
  await page.waitForFunction(() => parseInt(document.querySelector('#orbita-host').shadowRoot.querySelector('.scani .stat b')?.textContent) > 0);
  const first = parseInt(await page.locator('.scani .stat b').first().innerText()); // arranca con lo ya leído, no desde cero
  await page.locator('.sys').waitFor({ timeout: 30000 });
  assert.ok(first >= 100, 'empezó en ' + first); assert.equal(await count(page, 'No te siguen'), 60); assert.equal(await count(page, 'Mutuos'), 140);
  await page.reload(); await btn(page, /Ver último escaneo/).waitFor(); assert.equal(await btn(page, /Continuar escaneo/).count(), 0);
});

test('atajos, selección, búsqueda y lista blanca', async page => {
  await scan(page);
  await page.keyboard.press('2'); await page.locator('.row').first().waitFor();
  await page.keyboard.press('Control+a'); assert.match(await page.locator('.action').innerText(), /60 seleccionadas/);
  await shot(page, '5-lista');
  await page.keyboard.press('Escape'); assert.ok(await page.locator('.action').isHidden());
  await btn(page, /^25$/).click(); assert.match(await page.locator('.action').innerText(), /25 seleccionadas/);
  await page.keyboard.press('Escape');
  const before = await count(page, 'No te siguen'); await page.locator('.starb').first().click();
  assert.equal(await count(page, 'No te siguen'), before - 1); assert.equal(await count(page, 'Lista blanca'), 1);
  await page.locator('.app').focus(); await page.keyboard.press('/'); await page.keyboard.type('zzzz'); await page.locator('.empty').waitFor();
  await btn(page, 'Quitar búsqueda y filtros').click();
  await page.locator('.app').focus(); await page.keyboard.press('?'); await page.locator('.modal').waitFor(); await shot(page, '6-atajos'); await page.keyboard.press('Escape');
  assert.equal(await page.locator('.modal').count(), 0);
});

test('marcar una letra entera y quitar cuentas sueltas', async page => {
  await scan(page); await page.keyboard.press('2'); await page.locator('.row').first().waitFor();
  const groups = page.locator('.ghd'), text = () => page.locator('.action').innerText(), size = async i => parseInt((await groups.nth(i).locator('small').innerText()).split(' ').at(-1), 10);
  const a = await size(0), b = await size(2); assert.ok(a > 1 && b > 1);
  await groups.nth(0).locator('input').check(); assert.match(await text(), new RegExp('^' + a + ' seleccionadas'));
  await groups.nth(2).locator('input').check(); assert.match(await text(), new RegExp('^' + (a + b) + ' seleccionadas'));
  assert.equal(await page.locator('.abc .some').count(), 2);
  await page.locator('.row .cb').first().uncheck(); assert.match(await text(), new RegExp('^' + (a + b - 1) + ' seleccionadas'));
  assert.ok(await groups.nth(0).locator('input').evaluate(e => e.indeterminate)); assert.equal(await groups.nth(0).locator('small').innerText(), (a - 1) + ' de ' + a);
  await shot(page, '16-letras');
  await groups.nth(0).locator('input').check(); assert.match(await text(), new RegExp('^' + (a + b) + ' seleccionadas'));
  await groups.nth(0).locator('input').uncheck(); await groups.nth(2).locator('input').uncheck(); assert.ok(await page.locator('.action').isHidden());
  // un grupo que todavía no se ha dibujado también se cuenta entero
  await page.keyboard.press('Control+a'); assert.ok(await groups.last().locator('input').isChecked());
});

test('cola: recarga a medias, continuar y registro', async page => {
  await scan(page); await page.keyboard.press('2'); await btn(page, /^25$/).click();
  await btn(page, /Dejar de seguir \(25\)/).click(); await page.locator('.modal').waitFor(); await shot(page, '7-confirmar');
  await page.locator('.mfoot .btn.bad').click();
  await page.waitForFunction(() => document.querySelector('#orbita-host').shadowRoot.querySelectorAll('.log').length >= 6);
  await shot(page, '8-cola');
  await page.reload();
  await page.locator('.resume').waitFor(); await shot(page, '9-pendiente');
  await btn(page, 'Continuar la cola').click(); await page.locator('.mfoot .btn.bad').click();
  await btn(page, 'Volver a resultados').waitFor({ timeout: 90000 }); await shot(page, '10-terminada');
  await btn(page, 'Volver a resultados').click();
  const left = await count(page, 'Dejaste de seguir'); assert.ok(left >= 15, 'registro: ' + left);
  await page.reload(); assert.equal(await page.locator('.resume').count(), 0);
});

test('el límite de 24 h guarda el resto para después', async page => {
  await page.evaluate(() => localStorage.setItem('iu2_settings', JSON.stringify({ maxPerDay: 3, unfollowDelay: 1000 }))); await page.reload();
  await scan(page); await page.keyboard.press('2'); await btn(page, /^25$/).click();
  await btn(page, /Dejar de seguir \(25\)/).click(); await page.locator('.mfoot .btn.bad').click();
  await btn(page, 'Volver a resultados').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.log.pend').count(), 22);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('iu2_queue:demo')).users.length), 22);
  const sent = await page.evaluate(() => JSON.parse(localStorage.getItem('iu2_daily:demo')).length); assert.ok(sent <= 3, 'enviados ' + sent);
});

test('tema claro, inglés y ajustes', async page => {
  await scan(page); await btn(page, 'Usar tema claro').click(); await page.waitForTimeout(1500); await shot(page, '11-claro');
  await page.keyboard.press('2'); await page.locator('.cb').nth(1).check(); await shot(page, '12-claro-lista');
  await btn(page, 'Ajustes').click(); await page.locator('.modal').waitFor(); await shot(page, '13-ajustes'); await page.keyboard.press('Escape');
  await btn(page, 'Cambiar idioma').click(); await tab(page, 'Mutuals').waitFor();
  await page.reload(); assert.equal(await page.locator('.root').getAttribute('data-th'), 'light');
});

test('pantalla estrecha sin desbordes', async page => {
  const fits = async where => assert.ok(await page.evaluate(() => { const r = document.querySelector('#orbita-host').shadowRoot; return [...r.querySelectorAll('.app,.home,.list,.queue,.scanv')].every(e => e.scrollWidth <= e.clientWidth + 1); }), 'desborda: ' + where);
  await page.waitForTimeout(700); await shot(page, '14-estrecha'); await fits('inicio');
  await scan(page); await page.waitForTimeout(1200); await shot(page, '15-estrecha-resumen'); await fits('resumen');
  await tab(page, 'No te siguen').click(); await shot(page, '16-estrecha-lista'); await fits('lista');
}, { viewport: { width: 420, height: 860 } });

// El código real (no la demo) contra un Instagram simulado: nada sale a internet.
test('Instagram simulado: CSP, corte de red, reanudar por cursor y una baja', async demo => {
  const ctx = await demo.context().browser().newContext({ viewport: { width: 1300, height: 800 }, locale: 'es-ES' });
  await ctx.addCookies([['ds_user_id', '77'], ['csrftoken', 'x']].map(([name, value]) => ({ name, value, domain: 'www.instagram.com', path: '/' })));
  const mk = i => ({ pk_id: String(500 + i), username: 'persona_' + i, full_name: 'Persona ' + i, profile_pic_url: '' });
  const lists = { followers: Array.from({ length: 40 }, (_, i) => mk(i)), following: Array.from({ length: 30 }, (_, i) => mk(i + 20)) };
  const cursors = [], posts = [];
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url()), json = o => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', ...o }) });
    if (u.hostname !== 'www.instagram.com') return route.abort();
    const m = /friendships\/77\/(followers|following)\//.exec(u.pathname);
    if (m) {
      const q = u.searchParams.get('query'), all = lists[m[1]]; if (q) return json({ users: all.filter(x => x.username.includes(q)) });
      const at = Number(u.searchParams.get('max_id') || 0), end = at + Math.min(12, Number(u.searchParams.get('count'))); if (m[1] === 'followers') cursors.push(at);
      return json({ users: all.slice(at, end), next_max_id: end < all.length ? String(end) : undefined });
    }
    const d = /destroy\/(\d+)/.exec(u.pathname); if (d) { posts.push(d[1]); lists.following = lists.following.filter(x => x.pk_id !== d[1]); return json({ friendship_status: { following: false } }); }
    if (/users\/77\/info/.test(u.pathname)) return json({ user: { username: 'yo', follower_count: 40, following_count: 30 } });
    return route.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': "worker-src 'none'" }, body: '<body><script>/*"DTSGInitialData",[],{"token":"aa"} "LSD",[],{"token":"bb"}*/</script></body>' });
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(String(e))); page.on('dialog', d => d.accept());
  const load = async () => { await page.goto('https://www.instagram.com/'); await page.evaluate(() => localStorage.setItem('iu2_settings', JSON.stringify({ scanDelay: 500, scanPause: 4000, unfollowDelay: 1000 }))); await page.evaluate(await readFile(join(ROOT, 'orbita.js'), 'utf8')); };
  const has = n => page.waitForFunction(n => parseInt(document.querySelector('#orbita-host').shadowRoot.querySelector('.scani .stat b')?.textContent) >= n, n);
  await load(); await btn(page, 'Iniciar escaneo').click(); await has(12);
  await ctx.setOffline(true); await page.getByText(/Sin conexión/).waitFor({ timeout: 9000 }); await ctx.setOffline(false);
  await has(24); await btn(page, 'Cancelar').click(); await btn(page, /Continuar escaneo/).waitFor();
  const seen = Math.max(...cursors); await load(); await btn(page, /Continuar escaneo/).click();
  await page.locator('.sys').waitFor({ timeout: 60000 });
  assert.equal(cursors.filter(c => c === 0).length, 1, 'no vuelve a empezar'); assert.ok(Math.max(...cursors) >= seen);
  assert.equal(await count(page, 'No te siguen'), 10); assert.equal(await count(page, 'Mutuos'), 20);
  assert.equal(await page.locator('.note.warn').count(), 0);
  await tab(page, 'No te siguen').click(); await page.locator('.cb').first().check();
  await btn(page, /Dejar de seguir \(1\)/).click(); await page.locator('.mfoot .btn.bad').click();
  await btn(page, 'Volver a resultados').waitFor({ timeout: 30000 }); assert.equal(posts.length, 1);
  await btn(page, 'Volver a resultados').click(); assert.equal(await count(page, 'No te siguen'), 9); assert.equal(await count(page, 'Dejaste de seguir'), 1);
  await ctx.close();
});

// Cada prueba usa su propio navegador aislado, así que van de cuatro en cuatro.
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await queue.shift()(); }));
await browser.close(); server.close();
if (errors.length) console.log('Errores de página:\n' + errors.join('\n'));
console.log(`\n${passed} correctas, ${failed} fallidas`);
process.exit(failed || errors.length ? 1 : 0);
