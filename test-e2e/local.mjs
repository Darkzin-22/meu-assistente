// Teste da versão local (sem servidor), servida como no GitHub Pages em /meu-assistente/.
// Uso: VITE_LOCAL=1 npm run build && node test-e2e/local.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { said, utc } from './when.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'web', 'dist');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const PREFIX = '/meu-assistente/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

// Servidor estático simples (igual ao GitHub Pages: só arquivos, sem API).
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.pathname.startsWith(PREFIX)) { res.writeHead(404).end(); return; }
  let f = path.join(DIST, decodeURIComponent(u.pathname.slice(PREFIX.length)) || 'index.html');
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404).end('404'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(4010, r));
const BASE = `http://localhost:4010${PREFIX}`;

const results = [];
async function step(name, fn) {
  try { await fn(); results.push(['✅', name]); console.log('✅', name); } catch (err) { results.push(['❌', name]); console.log('❌', name, '\n   ', err.message.slice(0, 400)); }
}

const browser = await chromium.launch({ channel: 'chromium' }).catch(() => chromium.launch());
const context = await browser.newContext({ ...devices['iPhone 14 Pro'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: 'dark' });
await context.addInitScript(() => {
  window.__nextSpeech = '';
  class FakeSR {
    start() { this._t = setTimeout(() => this.onresult?.({ results: [Object.assign([{ transcript: window.__nextSpeech }], { isFinal: true })] }), 300); }
    stop() { clearTimeout(this._t); setTimeout(() => { this.onresult?.({ results: [Object.assign([{ transcript: window.__nextSpeech }], { isFinal: true })] }); this.onend?.(); }, 50); }
    abort() { this.onend?.(); }
  }
  window.SpeechRecognition = FakeSR;
  window.webkitSpeechRecognition = FakeSR;
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
const requests = [];
page.on('request', (r) => requests.push(r.url()));

// A resposta aparece no console da tela inicial ou no painel (outras abas): ambos usam .assistant.
const sheetText = () => page.locator('.assistant').first().innerText();
const currentId = () => page.evaluate(() => document.querySelector('.assistant')?.dataset.id || null);
async function waitExchange(prev) {
  await page.waitForFunction((p) => {
    const el = document.querySelector('.assistant');
    return el && el.dataset.id !== p && el.dataset.loading === 'false' && el.querySelector('.result');
  }, prev, { timeout: 10000 });
  await page.waitForTimeout(300);
  return sheetText();
}
async function textCommand(t) {
  const prev = await currentId();
  await page.fill('.dock-input input', t);
  await page.press('.dock-input input', 'Enter');
  return waitExchange(prev);
}
async function closeSheet() {
  const b = page.locator('.sheet-head button[aria-label="Fechar"]');
  if (await b.count()) { await b.first().click(); await page.waitForTimeout(450); }
}
async function holdMic(speech, ms = 900) {
  const prev = await currentId();
  await page.evaluate((s) => { window.__nextSpeech = s; }, speech);
  const box = await page.locator('button.mic').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
  return waitExchange(prev);
}


// Total do mês (aba Finanças).
async function monthTotal(pg = page) {
  await pg.click('.tabbar button:has-text("Finanças")');
  await pg.waitForSelector('.stat[data-k="month"] strong');
  await pg.waitForTimeout(300);
  return pg.locator('.stat[data-k="month"] strong').innerText();
}

await step('Primeira abertura pede só o nome (sem e-mail/senha)', async () => {
  await page.goto(BASE);
  await page.waitForSelector('text=Começar');
  assert.equal(await page.locator('input[type=password]').count(), 0);
  await page.fill('input[placeholder="Como você quer ser chamado?"]', 'Eduardo');
  await page.screenshot({ path: path.join(SHOTS, 'local-00-inicio.png') });
  await page.click('button:has-text("Começar")');
  await page.waitForSelector('.reactor-wrap');
  assert.match(await page.locator('.large-title').innerText(), /Eduardo/i);
});

await step('Despesa por texto', async () => {
  const t = await textCommand('Hoje comprei um açaí de 8 reais.');
  assert.match(t, /Registrado: Açaí — R\$\s?8,00 em Alimentação/);
  await closeSheet();
});

await step('Despesas por voz (duas numa frase)', async () => {
  const t = await holdMic('Gastei 20 reais em um lanche e 35 reais de gasolina');
  assert.match(t, /Lanche — R\$\s?20,00/);
  assert.match(t, /Gasolina — R\$\s?35,00 em Transporte/);
  await closeSheet();
});

await step('Tocar na esfera liga o microfone; tocar de novo envia', async () => {
  await page.click('.tabbar button:has-text("Início")');
  const prev = await currentId();
  await page.evaluate(() => { window.__nextSpeech = 'Quanto gastei este mês?'; });
  await page.locator('.orb-btn[aria-label="Falar com o Jarvis"]').click();
  await page.waitForSelector('.dock-input.recording');
  await page.waitForTimeout(500);
  await page.locator('.orb-btn[aria-label="Parar e enviar"]').click();
  await waitExchange(prev);
  assert.match(await page.locator('.assistant').innerText(), /R\$\s?\d/);
});
await step('Nome e ícones do app são os do Jarvis', async () => {
  const app = await page.evaluate(async () => {
    const m = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    const urls = [...m.icons.map((i) => [new URL(i.src, document.querySelector('link[rel=manifest]').href).href, i.sizes]), [document.querySelector('link[rel=apple-touch-icon]').href, '180x180']];
    const icons = await Promise.all(urls.map(async ([u, want]) => { const b = await createImageBitmap(await (await fetch(u)).blob()); return [`${b.width}x${b.height}`, want]; }));
    return { name: m.short_name, id: m.id, icons, title: document.title };
  });
  assert.equal(app.name, 'Jarvis'); assert.equal(app.title, 'Jarvis'); assert.equal(app.id, './');
  for (const [got, want] of app.icons) assert.equal(got, want);
});

await step('Compromisso por voz + botão "Adicionar ao Calendário"', async () => {
  const t = await holdMic(said + ' me lembre que tenho que passar no mercado às 4 da tarde');
  assert.match(t, /Agendado: Passar no mercado/);
  assert.equal(await page.locator('button:has-text("Adicionar ao Calendário")').count(), 1);
  await page.screenshot({ path: path.join(SHOTS, 'local-01-compromisso.png') });
  await closeSheet();
});

await step('Assinatura, correção e exclusão com confirmação', async () => {
  let t = await textCommand('Cadastre minha assinatura da Netflix por 39 reais mensais, todo dia 15.');
  assert.match(t, /Cadastrado: Netflix/);
  await closeSheet();
  t = await textCommand('Corrija o valor do açaí de hoje para 12 reais.');
  assert.match(t, /para R\$\s?12,00/);
  await closeSheet();
  t = await textCommand('Apague a despesa do lanche de hoje');
  await page.click('.result-confirm button:has-text("Confirmar")');
  await page.waitForSelector('.result-done');
  await closeSheet();
});

await step('Finanças: R$ 47,00 (12 + 35)', async () => {
  assert.match(await monthTotal(), /R\$\s?47,00/);
  await page.screenshot({ path: path.join(SHOTS, 'local-02-painel.png') });
});

await step('Dados continuam após fechar e reabrir o app', async () => {
  await page.close();
  const p2 = await context.newPage();
  await p2.goto(BASE);
  await p2.waitForSelector('.tabbar');
  assert.match(await monthTotal(p2), /R\$\s?47,00/);
  await p2.close();
});

const page2 = await context.newPage();
await step('Funciona sem internet (app e dados no aparelho)', async () => {
  await page2.goto(BASE);
  await page2.waitForSelector('.tabbar');
  await page2.waitForTimeout(1500); // service worker instala e guarda os arquivos
  await page2.reload();
  await page2.waitForSelector('.tabbar');
  await context.setOffline(true);
  await page2.reload();
  await page2.waitForSelector('.tabbar', { timeout: 10000 });
  await page2.fill('.dock-input input', 'gastei 15 reais de estacionamento');
  await page2.press('.dock-input input', 'Enter');
  await page2.waitForSelector('.result-done');
  assert.match(await page2.locator('.assistant').first().innerText(), /Estacionamento — R\$\s?15,00/);
  await context.setOffline(false);
});

await step('Meta de economia: semanas depois, o resumo do dia e os avisos dizem que ela está atrasada', async () => {
  await page2.bringToFront();
  const end = new Date(Date.now() + 300 * 864e5);
  await page2.fill('.dock-input input', `Quero juntar 6000 reais até ${end.getDate()}/${end.getMonth() + 1}/${end.getFullYear()} para a viagem`);
  await page2.press('.dock-input input', 'Enter');
  await page2.waitForSelector('.result-done:has-text("Você está no caminho")');
  assert.equal(await page2.locator('.day-brief').count(), 0); // no primeiro dia não há resumo
  await page2.waitForTimeout(600); // grava no aparelho
  await page2.close();
  const later = await context.newPage();
  await later.clock.install({ time: new Date(Date.now() + 75 * 864e5) });
  await later.goto(BASE);
  await later.waitForSelector('.day-brief');
  assert.match(await later.locator('.day-brief').innerText(), /Sua meta Viagem está R\$\s[\d.,]+ abaixo do ritmo/);
  await later.waitForSelector('.tone-alert .row:has-text("Meta Viagem")');
  await later.waitForSelector('.boot', { state: 'detached' });
  await later.screenshot({ path: path.join(SHOTS, 'local-03-resumo-do-dia.png') });
  await later.click('[aria-label="Fechar resumo"]');
  await later.click('.tone-alert .row:has-text("Meta Viagem")');
  await later.waitForSelector('.sheet .goal-hero');
  await later.close();
});

await step('Nenhuma chamada a servidor de dados (só arquivos estáticos)', async () => {
  const api = requests.filter((u) => u.includes('/api/'));
  assert.deepEqual(api, []);
});

await step('Sem erros de JavaScript', async () => {
  assert.deepEqual(pageErrors, []);
});

// Arquivo .ics do compromisso (num navegador de computador ele é baixado; no iPhone abre o Calendário)
const desk = await browser.newContext({ acceptDownloads: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
await step('.ics do compromisso tem os 4 alarmes', async () => {
  const p = await desk.newPage();
  await p.goto(BASE);
  await p.fill('input[placeholder="Como você quer ser chamado?"]', 'Teste');
  await p.click('button:has-text("Começar")');
  await p.waitForSelector('.reactor-wrap');
  await p.fill('.dock-input input', said + ' me lembre que tenho que passar no mercado às 4 da tarde');
  await p.press('.dock-input input', 'Enter');
  await p.waitForSelector('button:has-text("Adicionar ao Calendário")');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('button:has-text("Adicionar ao Calendário")')]);
  const ics = fs.readFileSync(await dl.path(), 'utf8');
  assert.match(ics, /SUMMARY:Passar no mercado/);
  assert.ok(ics.includes(`DTSTART:${utc(16)}`), ics);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 4, ics);
  assert.ok(ics.includes(`TRIGGER;VALUE=DATE-TIME:${utc(10, 0, -5)}`), ics);
  assert.ok(ics.includes(`TRIGGER;VALUE=DATE-TIME:${utc(15, 50)}`), ics);
});

await browser.close();
srv.close();
const failed = results.filter((r) => r[0] === '❌');
console.log(`\n${results.length - failed.length}/${results.length} etapas OK.`);
process.exit(failed.length ? 1 : 0);
