// Teste da versão que abre dentro do Claude, com um window.claude simulado e dois aparelhos da mesma pessoa.
// Uso: npm run build:claude && node test-e2e/claude.mjs
// O que é simulado: a IA, a voz, o ditado, o armazenamento e o salvamento de arquivos. O app é o de verdade.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { said } from './when.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'web', 'dist-claude');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
// Mesmas restrições da página publicada: nada de fora, sem fetch para outros endereços.
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'";

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/favicon.ico') { res.writeHead(204).end(); return; } // na página publicada, o ícone é do Claude
  const f = path.join(DIST, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
  if (!f.startsWith(DIST) || !fs.existsSync(f)) { res.writeHead(404).end('404'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'content-security-policy': CSP });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(4020, r));
const BASE = 'http://localhost:4020/';

const results = [];
async function step(name, fn) {
  try { await fn(); results.push(true); console.log('✅', name); } catch (err) { results.push(false); console.log('❌', name, '\n   ', err.message.slice(0, 500)); }
}

// ---------------------------------------------------------------- Armazenamento e IA simulados (no Node, compartilhados)
const store = new Map(); // caminho → dados
const leases = new Map();
const pages = new Set();
const prompts = []; // tudo o que foi enviado à IA
let aiMode = 'ok';
let writes = 0; // gravações do índice no armazenamento

async function dbOp(op, p, body) {
  assert.match(p, /^data\/users\/u-eduardo\/[\w-]+$/, `gravou fora da área privada: ${p}`);
  if (op === 'get') return store.has(p) ? store.get(p) : null;
  if (op === 'acquire') {
    const l = leases.get(p);
    if (l && l.holder !== body.holder && l.until > Date.now()) return { acquired: false, expiresAt: new Date(l.until).toISOString() };
    leases.set(p, { holder: body.holder, until: Date.now() + body.ttlMs });
    return { acquired: true };
  }
  if (op === 'set') { assert.ok(JSON.stringify(body).length < 256 * 1024, 'documento grande demais'); store.set(p, body); if (p.endsWith('/principal')) writes++; }
  if (op === 'delete') store.delete(p);
  for (const pg of pages) pg.evaluate(([k, v]) => window.__dbPush?.(k, v), [p, store.get(p) ?? null]).catch(() => {});
  return true;
}
const J = (o) => JSON.stringify({ reply: '', web_query: null, actions: [], ...o });
function brain({ prompt, webSearch }) {
  prompts.push({ prompt, webSearch });
  if (aiMode !== 'ok') return { error: aiMode };
  if (webSearch && /previsão do tempo/.test(prompt)) return { text: JSON.stringify({ city: 'Santos, SP', lat: -23.9, lon: -46.3, temp: 29, feels: 31, humidity: 70, wind: 12, kind: 'clear', desc: 'céu limpo', max: 32, min: 23, rain: 10 }) };
  if (webSearch) return { text: 'O dólar fechou ontem perto de cinco reais.', sources: [{ url: 'https://exemplo.com/dolar', title: 'Cotação do dólar' }, { url: 'javascript:alert(1)', title: 'ruim' }] };
  const msg = prompt.slice(prompt.lastIndexOf('Mensagem'));
  if (/dólar/.test(msg)) return { text: J({ reply: 'Vou verificar.', web_query: 'cotação do dólar hoje' }) };
  if (/torrei/.test(msg)) return { text: J({ reply: 'Anotado, senhor. Belo gesto.', actions: [{ type: 'create_expense', amount: 50, description: 'Presente da mãe', category: 'Presentes' }] }) };
  if (/triste/.test(msg)) return { text: J({ reply: 'Sinto muito, Eduardo. Quer me contar o que aconteceu? Estou aqui.' }) };
  return { text: J({ reply: 'Pois não, senhor.' }) };
}

/** Roda dentro da página: monta o window.claude. */
function fakeClaude({ noDb, noDictation }) {
  window.__said = []; window.__saved = []; window.__dialogs = 0;
  for (const k of ['alert', 'confirm', 'prompt']) window[k] = () => { window.__dialogs++; };
  const err = (code) => Object.assign(new Error(code), { code });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const watchers = new Map();
  const snap = (id, d) => ({ id, exists: d !== null, data: () => (d === null ? undefined : structuredClone(d)), metadata: { fromCache: false, hasPendingWrites: false } });
  window.__dbPush = (p, v) => (watchers.get(p) || []).forEach((fn) => fn(snap(p, v)));
  const doc = (p) => ({
    get: async () => snap(p, await window.__db('get', p)),
    set: async (d) => { await window.__db('set', p, d); },
    delete: async () => { await window.__db('delete', p); },
    acquire: async (o) => window.__db('acquire', p, o),
    onSnapshot(next) {
      watchers.set(p, [...(watchers.get(p) || []), next]);
      window.__db('get', p).then((d) => next(snap(p, d)));
      return () => watchers.set(p, watchers.get(p).filter((f) => f !== next));
    },
  });
  const sample = async (prompt, o = {}) => {
    const r = await window.__ai({ prompt: String(prompt), webSearch: !!o.webSearch });
    if (r.error) throw err(r.error);
    for (let i = 12; i < r.text.length; i += 12) { o.onText?.({ delta: r.text.slice(i - 12, i), text: r.text.slice(0, i) }); await wait(25); }
    return { text: r.text, truncated: false, sources: r.sources || [] };
  };
  sample.limits = async () => ({ webSearch: true });
  let ttsState = () => {};
  const tts = {
    async speak(lines) { window.__said.push((Array.isArray(lines) ? lines.map((l) => l.text) : [lines]).join(' ')); ttsState({ state: 'speaking' }); await wait(60); ttsState({ state: 'idle' }); },
    async stop() { ttsState({ state: 'idle' }); },
    onState(f) { ttsState = f; return () => {}; }, onPosition: () => () => {}, onSound: () => () => {}, soundButton: async () => false,
  };
  let on = {};
  const dictation = {
    async start() { on.state({ state: 'starting' }); await wait(40); on.state({ state: 'listening' }); on.partial({ text: window.__speech.slice(0, 8) }); },
    async stop() { on.final({ text: window.__speech }); on.state({ state: 'idle', reason: 'stopped' }); },
    onPartial(f) { on.partial = f; return () => {}; }, onFinal(f) { on.final = f; return () => {}; }, onState(f) { on.state = f; return () => {}; },
  };
  const caps = {
    sample, tts, dictation: noDictation ? null : dictation,
    db: noDb ? null : { collection: (c) => ({ doc: (id) => doc(`${c}/${id}`) }) },
    user: { id: async () => 'u-eduardo' },
    downloads: { save: async ({ filename, data }) => { window.__saved.push({ filename, text: typeof data === 'string' ? data : await new Response(data).text() }); } },
  };
  // Versão nova publicada com a página aberta: a página recarrega com o que ela mesma guardou.
  let keep = null;
  window.__republish = () => { sessionStorage.setItem('__hot', JSON.stringify(keep())); };
  const hot = { snapshot(f) { keep = f; }, ready(f) { const d = sessionStorage.getItem('__hot'); sessionStorage.removeItem('__hot'); f(d ? JSON.parse(d) : undefined); } };
  window.claude = { hot, use: async (n) => { await wait(150); return caps[n] ?? null; } };
}

const browser = await chromium.launch({ channel: 'chromium' }).catch(() => chromium.launch());
const pageErrors = [], outside = [];
async function openDevice(options, fake = {}) {
  const context = await browser.newContext({ locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: 'dark', ...options });
  await context.exposeFunction('__db', dbOp);
  await context.exposeFunction('__ai', brain);
  await context.addInitScript(fakeClaude, fake);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  pages.add(page);
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && pageErrors.push(`${m.text()} ${m.location().url}`));
  page.on('request', (r) => { if (!r.url().startsWith(BASE) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await page.goto(BASE);
  return page;
}
async function say(page, text) {
  const prev = await page.evaluate(() => document.querySelector('.assistant')?.dataset.id || null);
  await page.fill('.dock-input input', text);
  await page.press('.dock-input input', 'Enter');
  await answered(page, prev);
  return page.locator('.assistant').first().innerText();
}
const answered = (page, prev) => page.waitForFunction((p) => { const e = document.querySelector('.assistant'); return e && e.dataset.id !== p && e.dataset.loading === 'false'; }, prev);
async function month(page) {
  await page.click('.tabbar button:has-text("Finanças")');
  const v = await page.locator('.stat[data-k="month"] strong').innerText();
  await page.click('.tabbar button:has-text("Início")');
  return v.replace(/\s/g, ' ');
}
const until = async (fn, what) => { for (let i = 0; i < 40; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`não aconteceu: ${what}`); };

// ---------------------------------------------------------------- Celular
const phone = await openDevice({ ...devices['iPhone 14 Pro'] }, { noDictation: true });
await step('Abre sem conta nem senha e guarda o nome', async () => {
  await phone.fill('input[placeholder="Como você quer ser chamado?"]', 'Eduardo');
  await phone.click('button:has-text("Começar")');
  await phone.waitForSelector('.reactor-wrap');
  assert.match(await phone.locator('.large-title').innerText(), /Eduardo/);
});
await step('Comando simples é resolvido na hora, sem usar a IA', async () => {
  assert.match(await say(phone, 'Hoje comprei um açaí de 8 reais'), /Registrado: Açaí — R\$\s?8,00/);
  assert.equal(prompts.length, 0);
});
await step('A IA conversa, a resposta aparece enquanto chega e é falada em voz alta', async () => {
  const seen = phone.waitForSelector('.reply-live');
  const t = await say(phone, 'Estou meio triste hoje');
  await seen;
  assert.match(t, /Sinto muito, Eduardo/);
  await until(async () => (await phone.evaluate(() => window.__said)).some((x) => /Sinto muito/.test(x)), 'fala');
  await phone.waitForSelector('.boot', { state: 'detached' });
  await phone.screenshot({ path: path.join(SHOTS, 'claude-01-conversa.png') });
});
await step('A IA entende gíria e vira despesa validada', async () => {
  const t = await say(phone, 'Rapaz, torrei cinquentinha num mimo pra minha mãe');
  assert.match(t, /Presente da mãe — R\$\s?50,00/);
  assert.equal(await month(phone), 'R$ 58,00');
});
await step('Pesquisa na internet: só a pergunta sai, e as fontes são links seguros', async () => {
  const t = await say(phone, 'Quanto está o dólar?');
  assert.match(t, /O dólar fechou ontem/);
  const web = prompts.filter((p) => p.webSearch);
  assert.equal(web.length, 1);
  assert.doesNotMatch(web[0].prompt, /Eduardo|58|Presente|Açaí/);
  assert.deepEqual(await phone.locator('.sources a').evaluateAll((a) => a.map((x) => x.href)), ['https://exemplo.com/dolar']);
});
await step('Clima só é pesquisado quando a pessoa pede', async () => {
  const before = prompts.length;
  await phone.click('button:has-text("Escolher cidade")');
  assert.equal(await phone.locator('button:has-text("Usar minha localização")').count(), 0);
  await phone.fill('input[placeholder="Ex.: São Paulo"]', 'Santos');
  await phone.click('button:has-text("Salvar cidade")');
  assert.match(await phone.locator('.weather-temp').innerText(), /29/);
  assert.equal(prompts.length, before + 1);
});
await step('Compromisso: o arquivo do Calendário sai pelo salvamento do Claude', async () => {
  await say(phone, `${said} me lembre que tenho que passar no mercado às 4 da tarde`);
  await phone.click('button:has-text("Adicionar ao Calendário")');
  await until(async () => (await phone.evaluate(() => window.__saved.length)) === 1, 'arquivo');
  const [f] = await phone.evaluate(() => window.__saved);
  assert.match(f.filename, /\.ics$/);
  assert.equal((f.text.match(/BEGIN:VALARM/g) || []).length, 4);
});

// ---------------------------------------------------------------- Computador
let pc;
await step('O computador abre com os mesmos dados, sem cadastro', async () => {
  await until(async () => store.has('data/users/u-eduardo/principal') && (await phone.locator('.topbar-status').innerText()).trim() === '', 'celular salvou');
  pc = await openDevice({ viewport: { width: 1280, height: 800 } });
  await pc.waitForSelector('.reactor-wrap');
  assert.match(await pc.locator('.large-title').innerText(), /Eduardo/);
  assert.equal(await month(pc), 'R$ 58,00');
  await pc.waitForSelector('.boot', { state: 'detached' });
  await pc.screenshot({ path: path.join(SHOTS, 'claude-02-computador.png') });
});
await step('Ditado no computador: segurar, falar e soltar', async () => {
  await pc.evaluate(() => { window.__speech = 'gastei 20 reais de estacionamento'; });
  const prev = await pc.evaluate(() => document.querySelector('.assistant')?.dataset.id || null);
  const b = await pc.locator('button.mic').boundingBox();
  await pc.mouse.move(b.x + 20, b.y + 20);
  await pc.mouse.down();
  await pc.waitForTimeout(600);
  await pc.mouse.up();
  await answered(pc, prev);
  assert.match(await pc.locator('.assistant').innerText(), /Estacionamento — R\$\s?20,00/);
});
await step('O celular recebe a mudança sozinho', async () => {
  await until(async () => (await month(phone)) === 'R$ 78,00', 'celular em R$ 78,00');
});
await step('Os dois gravam ao mesmo tempo e nada se perde', async () => {
  await Promise.all([say(phone, 'Gastei 10 reais no café'), say(pc, 'Gastei 12 reais de ônibus')]);
  await until(async () => (await month(phone)) === 'R$ 100,00' && (await month(pc)) === 'R$ 100,00', 'os dois em R$ 100,00');
});
await step('Sem mudança, os aparelhos ficam quietos (não gravam à toa)', async () => {
  for (const p of [phone, pc]) await until(async () => (await p.locator('.topbar-status').innerText()).trim() === '', 'salvou');
  const before = writes;
  for (const tab of ['Finanças', 'Agenda', 'Assinaturas', 'Início']) for (const p of [phone, pc]) await p.click(`.tabbar button:has-text("${tab}")`);
  await phone.waitForTimeout(3000);
  assert.equal(writes, before);
});
await step('Continua tudo lá depois de recarregar', async () => {
  await until(async () => (await phone.locator('.topbar-status').innerText()).trim() === '', 'salvou');
  await phone.reload();
  await phone.waitForSelector('.reactor-wrap');
  assert.equal(await month(phone), 'R$ 100,00');
});
await step('Atualização publicada com o app aberto não apaga o que estava sendo digitado', async () => {
  await phone.click('.tabbar button:has-text("Agenda")');
  await phone.fill('.dock-input input', 'Gastei 30 reais em');
  await phone.evaluate(() => window.__republish());
  await phone.reload();
  await phone.waitForSelector('.month-grid');
  assert.equal(await phone.inputValue('.dock-input input'), 'Gastei 30 reais em');
  await phone.click('.tabbar button:has-text("Início")');
});
await step('Limite do plano e recusa: explica, e finanças e agenda seguem funcionando', async () => {
  aiMode = 'rate_limited';
  assert.match(await say(phone, 'O que você acha de robôs?'), /limite de uso do seu plano/);
  aiMode = 'not_granted';
  assert.match(await say(phone, 'O que você acha de foguetes?'), /não está liberada/);
  assert.match(await say(phone, 'Gastei 5 reais no pão'), /Registrado: Pão — R\$\s?5,00/);
  aiMode = 'ok';
});
await step('Ajustes: IA, voz do Claude, memória e nome sem janelas do navegador', async () => {
  await say(pc, 'Guarde que meu aniversário é 12 de maio');
  await pc.click('.tabbar button:has-text("Ajustes")');
  await pc.waitForSelector('text=Conversa com IA');
  await pc.waitForSelector('text=Meu aniversário é 12 de maio');
  await pc.waitForSelector('option:has-text("Aveludada")', { state: 'attached' });
  await pc.click('.row:has-text("Seu nome")');
  await pc.locator('.sheet input').fill('Edu');
  await pc.click('.sheet button:has-text("Salvar")');
  await pc.waitForSelector('.row:has-text("Edu")');
  await pc.screenshot({ path: path.join(SHOTS, 'claude-03-ajustes.png') });
});
await step('Sem armazenamento na conta: avisa que os dados estão só neste aparelho', async () => {
  const p = await openDevice({ ...devices['iPhone 14 Pro'] }, { noDb: true, noDictation: true });
  await p.fill('input[placeholder="Como você quer ser chamado?"]', 'Visita');
  await p.click('button:has-text("Começar")');
  await p.waitForSelector('.topbar .pill:has-text("Só neste aparelho")');
  assert.match(await say(p, 'Gastei 7 reais no suco'), /Registrado/);
});
await step('Nada sai da página, nenhuma janela do navegador e nenhum erro', async () => {
  assert.deepEqual(outside, []);
  for (const p of pages) assert.equal(await p.evaluate(() => window.__dialogs), 0);
  assert.deepEqual(pageErrors, []);
});

await browser.close();
srv.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} etapas OK.`);
process.exit(results.every(Boolean) ? 0 : 1);
