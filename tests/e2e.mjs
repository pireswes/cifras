// Fluxo completo no Chromium, com a extensão carregada. Uso: npm run e2e
// Um servidor local responde no lugar do site; nada sai desta máquina.
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { PAGES, URL_BASE } from './fixtures.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = 'http://localhost:8765/';
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const ext = resolve('extension');
const tmp = mkdtempSync(join(tmpdir(), 'cifras-'));
let failed = 0;
let visits = 0;
let captchaSolved = false;

execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=tabs.ultimate-guitar.com', '-keyout', join(tmp, 'k.pem'), '-out', join(tmp, 'c.pem')], { stdio: 'ignore' });
const cert = readFileSync(join(tmp, 'c.pem'));
const spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const site = createServer({ cert, key: readFileSync(join(tmp, 'k.pem')) }, (req, res) => {
  const name = new URL(req.url, 'https://x').pathname.split('/').pop();
  if (!PAGES[name]) return res.writeHead(404).end();
  visits++;
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end((name === 'captcha' && captchaSolved ? PAGES.completa : PAGES[name])());
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const server = spawn('python3', ['-m', 'http.server', '8765'], { stdio: 'ignore' });
for (let i = 0; i < 50 && !(await fetch(APP).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));

async function session(name) {
  const work = mkdtempSync(join(tmp, `${name}-`));
  const ctx = await chromium.launchPersistentContext(work, {
    channel: 'chromium', viewport: { width: 1280, height: 860 }, deviceScaleFactor: shots ? 2 : 1, acceptDownloads: true, colorScheme: 'light',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-proxy-server',
      `--host-resolver-rules=MAP tabs.ultimate-guitar.com:443 127.0.0.1:${site.address().port}`, `--ignore-certificate-errors-spki-list=${spki}`],
  });
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let broken = false;
  const step = async (title, fn) => {
    if (broken) return console.log('pulado', title);
    try { await fn(); console.log('ok   ', title); } catch (e) {
      failed++; broken = true;
      console.log('FALHA', title, '\n', e.message);
      if (shots) await page.screenshot({ path: `${shots}/falha-${name}.png` });
    }
  };
  const shot = (n) => (shots ? page.screenshot({ path: `${shots}/${n}.png` }) : null);
  const text = (sel) => page.locator(sel).innerText();
  const load = async (n) => { await page.fill('#link', `${URL_BASE}${n}?no_redirect`); await page.click('#link-go'); };
  const chords = () => page.locator('#sheet .chord').allInnerTexts();
  const closeEditor = async () => { await page.click('#editor-cancel'); await page.locator('#ask .danger').click(); await page.waitForSelector('#editor', { state: 'hidden' }); };
  await page.goto(APP);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  return { ctx, worker, page, errors, step, shot, text, load, chords, closeEditor, work };
}

async function reading(done) {
  const { ctx, page, errors, step, shot, text, load, chords, work } = await session('leitura');
await step('biblioteca vazia e link inválido', async () => {
  await shot('1-vazio');
  await page.fill('#link', 'https://exemplo.com/tab/x');
  await page.click('#link-go');
  assert.match(await text('#link-status'), /Use o link/);
});

await step('link completo: acordes, letra, ritmo, notas, capo e autor', async () => {
  const before = ctx.pages().length;
  const seen = visits;
  await load('completa');
  await page.waitForSelector('#editor[open]');
  assert.equal(await page.inputValue('[name=title]'), 'Janela & Café');
  assert.equal(await page.inputValue('[name=originalCapo]'), '2');
  assert.match(await page.inputValue('#editor [name=notes]'), /abafe com a palma/);
  assert.equal(await page.locator('#preview .rhythm').count(), 2);
  assert.ok(!(await page.inputValue('[name=sourceText]')).includes('[ch]'));
  assert.equal(ctx.pages().length, before, 'a aba aberta deve ser fechada');
  assert.ok(visits > seen);
  await shot('2-previa');
  await page.click('#editor-save');
  await page.waitForSelector('#sheet .chord');
  assert.match(await text('.credit'), /autor_teste/);
  assert.deepEqual((await chords()).slice(0, 4), ['G', 'D/F#', 'Em7', 'C']);
  await page.locator('#toast').waitFor({ state: 'hidden' });
  await shot('3-leitura');
});

await step('acorde fica sobre a mesma coluna da letra', async () => {
  const [c, l] = await page.locator('.block.pair').first().locator('.row').evaluateAll((r) => r.map((x) => x.textContent));
  assert.equal(c, 'G              D/F#');
  assert.equal(l, 'Café na mesa e a janela aberta');
});

await step('transpor, capo, aviso de tablatura e voltar', async () => {
  await page.click('[data-act="tone+"]');
  assert.deepEqual((await chords()).slice(0, 4), ['Ab', 'Eb/G', 'Fm7', 'Db']);
  assert.equal(await text('#tone'), 'Ab');
  assert.ok(await page.isVisible('#tab-warning'));
  await page.click('#reset');
  await page.click('[data-act="capo-"]');
  await page.click('[data-act="capo-"]');
  assert.deepEqual((await chords()).slice(0, 4), ['A', 'E/G#', 'F#m7', 'D']);
  assert.equal(await text('#tone'), 'G');
  await page.click('#reset');
  assert.deepEqual((await chords()).slice(0, 4), ['G', 'D/F#', 'Em7', 'C']);
});

await step('painel lateral: acordes no tom atual e ritmo ao lado da cifra', async () => {
  const cards = () => page.locator('#panel .chord-name').allInnerTexts();
  assert.deepEqual(await cards(), ['G', 'D/F#', 'Em7', 'C', 'Cadd9', 'Am7', 'D']);
  assert.equal(await page.locator('#panel .chord-card svg').count(), 7);
  assert.equal(await page.locator('#panel .rhythm').count(), 2);
  const box = await page.locator('#panel').boundingBox();
  const sheet = await page.locator('#sheet').boundingBox();
  assert.ok(box.x >= sheet.x + sheet.width, 'painel à direita');
  const rhythm = await page.locator('#panel .rhythm').last().boundingBox();
  const bar = await page.locator('#toolbar').boundingBox();
  assert.ok(rhythm.y + rhythm.height <= bar.y, 'ritmo visível sem rolar o painel');
  assert.ok(bar.height < 70, 'controles em uma linha');
  const lines = await page.locator('#panel .bar').evaluateAll((bars) => bars.map((b) => {
    const edge = b.closest('#panel').getBoundingClientRect().right;
    const r = [...b.children].map((x) => x.getBoundingClientRect());
    return { beats: r.length, tops: new Set(r.map((x) => x.top)).size, inside: r.at(-1).right <= edge };
  }));
  assert.deepEqual(lines, [{ beats: 4, tops: 1, inside: true }, { beats: 4, tops: 1, inside: true }], 'um compasso por linha');
  const tall = await page.locator('#panel .stroke svg').evaluateAll((a) => Math.min(...a.map((x) => x.getBoundingClientRect().height)));
  assert.ok(tall >= 30, `setas com ${tall}px`);
  const [verse, chorus] = await page.locator('#panel .rhythm').evaluateAll((r) => r.map((x) => x.getBoundingClientRect()).map((b) => ({ top: b.top, bottom: b.bottom })));
  assert.ok(chorus.top >= verse.bottom, 'ritmo do refrão começa em linha nova');
  await shot('7-painel');
  await page.click('[data-act="tone+"]');
  assert.equal((await cards())[0], 'Ab');
  await page.locator('#scroll').evaluate((e) => { e.scrollTop = 300; });
  assert.ok((await page.locator('#panel').boundingBox()).y >= 0, 'painel acompanha a rolagem');
  await page.locator('#scroll').evaluate((e) => { e.scrollTop = 0; });
  await page.click('#reset');
  await page.click('#panel-toggle');
  assert.ok(!(await page.isVisible('#panel')));
  await page.click('#panel-toggle');
  assert.ok(await page.isVisible('#panel'));
});

await step('diagrama do acorde', async () => {
  await page.locator('#sheet .chord', { hasText: 'Cadd9' }).first().click();
  await page.waitForSelector('#chord-pop svg');
  await shot('4-diagrama');
  await page.keyboard.press('Escape');
});

await step('rolagem com espaço e setas', async () => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.locator('#song h1').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await text('#speed'), '7');
  await page.keyboard.press('Space');
  await page.waitForTimeout(1200);
  await page.keyboard.press('Space');
  const y = await page.locator('#scroll').evaluate((e) => e.scrollTop);
  assert.ok(y > 15, `rolou ${y}px`);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#scroll').evaluate((e) => e.scrollTop), y);
  await page.setViewportSize({ width: 1280, height: 860 });
});

await step('ajustes continuam depois de recarregar', async () => {
  await page.click('[data-act="tone+"]');
  await page.waitForTimeout(600);
  await page.reload();
  await page.waitForSelector('#sheet .chord');
  assert.equal(await text('#speed'), '7');
  assert.equal((await chords())[0], 'Ab');
  await page.click('#reset');
});

await step('link repetido pergunta e atualiza sem duplicar', async () => {
  await load('completa');
  await page.waitForSelector('#editor[open]');
  await page.click('#editor-save');
  assert.match(await text('#ask-title'), /já tem/);
  await page.locator('#ask .primary').click();
  await page.waitForSelector('#editor', { state: 'hidden' });
  assert.equal(await page.locator('.song-item').count(), 1);
  assert.equal(await text('#speed'), '7');
});

await step('colar texto, corrigir linha e buscar sem acento', async () => {
  await page.click('#paste');
  await page.fill('[name=sourceText]', 'Capo: 3\nTom: Am\n\nAm        F\nCanção sem dono\nA\nE');
  assert.equal(await page.inputValue('[name=originalCapo]'), '3');
  assert.equal(await page.inputValue('[name=key]'), 'Am');
  const button = page.locator('[data-line="5"]');
  assert.equal(await button.innerText(), 'acordes');
  await button.click();
  assert.equal(await button.innerText(), 'letra');
  await page.fill('[name=title]', 'Canção de Teste');
  await page.click('#editor-save');
  await page.waitForSelector('#editor', { state: 'hidden' });
  assert.deepEqual(await chords(), ['Am', 'F', 'E']);
  await page.fill('#search', 'cancao');
  assert.equal(await page.locator('.song-item').count(), 1);
  await page.fill('#search', '');
});

await step('biblioteca agrupada por artista', async () => {
  assert.deepEqual(await page.locator('.artist-name').allInnerTexts(), ['Banda Fictícia', 'Sem artista']);
  await page.locator('.artist-group summary').first().click();
  await page.reload();
  await page.waitForSelector('.artist-group');
  assert.ok(!(await page.isVisible('.song-item >> text=Janela')), 'grupo fechado continua fechado');
  await page.fill('#search', 'janela');
  assert.ok(await page.isVisible('.song-item >> text=Janela'), 'busca abre o grupo');
  await page.fill('#search', '');
  await page.locator('.artist-group summary').first().click();
});

await step('backup: exporta, exclui e recupera', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const file = join(work, 'backup.json');
  await dl.saveAs(file);
  assert.equal(JSON.parse(readFileSync(file)).songs.length, 2);
  await page.locator('.credit .link', { hasText: 'Excluir' }).click();
  await page.locator('#ask .danger').click();
  await page.waitForFunction(() => document.querySelectorAll('.song-item').length === 1);
  await page.setInputFiles('#restore-file', file);
  await page.waitForFunction(() => document.querySelectorAll('.song-item').length === 2);
  writeFileSync(join(work, 'ruim.json'), '{"a":1}');
  await page.setInputFiles('#restore-file', join(work, 'ruim.json'));
  await page.waitForFunction(() => /não é um backup/.test(document.querySelector('#toast').textContent));
  assert.equal(await page.locator('.song-item').count(), 2);
});

await step('tema escuro e janela estreita, sem cortar a cifra', async () => {
  await page.locator('.song-item', { hasText: 'Janela' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('#toast').waitFor({ state: 'hidden' });
  await shot('5-escuro');
  await page.setViewportSize({ width: 400, height: 800 });
  await page.waitForTimeout(300);
  const over = await page.locator('#sheet').evaluate((s) => [...s.querySelectorAll('.row')].filter((r) => r.scrollWidth > s.clientWidth + 1).length);
  assert.equal(over, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot('6-estreito');
  const p = await page.locator('#panel').boundingBox();
  assert.ok(p.y < (await page.locator('#sheet').boundingBox()).y, 'painel antes da cifra');
  await page.setViewportSize({ width: 1280, height: 860 });
});

await done;
await step('abre sem servidor', async () => {
  server.kill();
  await new Promise((r) => setTimeout(r, 400));
  const n = errors.length;
  await page.reload();
  await page.waitForSelector('#sheet .chord');
  await page.locator('#sheet .chord').first().click();
  await page.waitForSelector('#chord-pop svg');
  errors.length = n; // falhas de rede são esperadas aqui
});

await step('nenhum erro no console', async () => assert.deepEqual(errors, []));
  await ctx.close();
}

async function robotPages() {
  const { ctx, page, errors, step, load, closeEditor } = await session('robo');
await step('sem ritmo e sem notas: nada é inventado', async () => {
  await load('sem-ritmo');
  await page.waitForSelector('#editor[open]');
  assert.equal(await page.locator('#preview .rhythm').count(), 0);
  await closeEditor();
  await load('sem-notas');
  await page.waitForSelector('#editor[open]');
  assert.equal(await page.inputValue('#editor [name=notes]'), '');
  assert.equal(await page.inputValue('[name=originalCapo]'), '0');
  await closeEditor();
});

await step('dados só em JavaScript também funcionam', async () => {
  await load('so-javascript');
  await page.waitForSelector('#editor[open]');
  assert.equal(await page.locator('#preview .rhythm').count(), 2);
  await closeEditor();
});

await step('página alterada: usa o texto visível e avisa', async () => {
  await load('alterada');
  await page.waitForSelector('#editor[open]', { timeout: 20000 });
  assert.equal(await page.inputValue('[name=artist]'), 'Banda Fictícia');
  assert.ok(await page.isVisible('#editor-warning'));
  await closeEditor();
});

await step('Pro é recusado', async () => {
  await load('pro');
  await page.waitForFunction(() => /Pro\/Official/.test(document.querySelector('#link-status').textContent));
});

const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
await step('autor sem conta fica sem crédito', async () => {
  await load('sem-notas');
  await page.waitForSelector('#editor[open]');
  await page.click('#editor-save');
  await page.waitForSelector('.credit');
  assert.ok(!(await page.locator('.credit').innerText()).includes('Cifra de'));
  const after = await page.locator('#sheet .section', { hasText: 'Chorus' }).evaluate((e) => e.nextElementSibling.className);
  assert.match(after, /pair/);
});

await step('robô: nenhum erro no console', async () => assert.deepEqual(errors, []));
  await ctx.close();
}

async function robotTrouble() {
  const { ctx, worker, page, step, text, load, closeEditor } = await session('bloqueio');
await step('conteúdo malicioso vira texto', async () => {
  await load('maliciosa');
  await page.waitForSelector('#editor[open]');
  await page.click('#editor-save');
  await page.waitForSelector('.notes');
  assert.match(await text('#song h1'), /<img/);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  await page.locator('.credit .link', { hasText: 'Excluir' }).click();
  await page.locator('#ask .danger').click();
  await page.waitForFunction(() => !document.querySelector('.song-item'));
});

await step('verificação do site: deixa a aba aberta; ícone conclui depois', async () => {
  await load('captcha');
  await page.waitForFunction(() => /A aba ficou aberta/.test(document.querySelector('#link-status').textContent), null, { timeout: 40000 });
  const open = ctx.pages().find((p) => p.url().includes('captcha'));
  assert.ok(open);
  captchaSolved = true;
  await open.reload();
  await open.bringToFront();
  const report = await worker.evaluate(() => diagnose());
  assert.equal(report.encontrado, true);
  assert.ok(!JSON.stringify(report).includes('janela aberta'), 'diagnóstico não leva a letra');
  assert.deepEqual(await worker.evaluate(() => saveActive()), { ok: true });
  await page.waitForSelector('#editor[open]');
  await open.close();
  await closeEditor();
});
  await ctx.close();
}

const robots = Promise.all([robotPages(), robotTrouble()]);
await Promise.all([reading(robots), robots]);
site.close();
site.closeAllConnections();
server.kill();
console.log(failed ? `\n${failed} falha(s)` : '\nTudo certo');
process.exit(failed ? 1 : 0);
