// Resumo do dia e e-mails fora do Claude.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'assist-brief-'));
process.env.ANTHROPIC_API_KEY = '';
const { openDb } = await import('../server/db.js');
const { buildApp } = await import('../server/app.js');
const { setNow } = await import('../server/time.js');

let db, app, cookie;
const web = async (method, url, body) => (await app.inject({ method, url, headers: { cookie, 'x-requested-with': 'fetch', ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined })).json();
before(async () => {
  setNow('2026-12-22T09:00:00-03:00');
  db = openDb(':memory:');
  app = await buildApp(db, { serveStatic: false });
  const r = await app.inject({ method: 'POST', url: '/api/auth/register', headers: { 'x-requested-with': 'fetch', 'content-type': 'application/json' }, payload: JSON.stringify({ email: 'eu@x.com', password: '12345678', name: 'Eduardo' }) });
  cookie = r.headers['set-cookie'].split(';')[0];
});
after(async () => { await app.close(); setNow(null); });

test('resumo do dia: saudação separada, compromissos, gastos e metas, sem entrar no histórico', async () => {
  await web('POST', '/api/command', { text: 'Reunião com o contador hoje às 15h' });
  await web('POST', '/api/command', { text: 'Gastei 45 reais no almoço' });
  await web('POST', '/api/command', { text: 'Quero juntar 1200 reais até junho para a viagem' });
  const n = db.prepare('SELECT COUNT(*) n FROM commands').get().n;
  const b = await web('GET', '/api/briefing');
  assert.equal(b.greeting, 'Bom dia, Eduardo.');
  assert.match(b.message, /^Hoje você tem um compromisso: .*às 15:00\./);
  assert.match(b.message, /gastou R\$\s45,00/);
  assert.match(b.message, /Sua meta Viagem está no caminho, com 0%\.$/);
  assert.equal(b.external, '');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM commands').get().n, n);
});

test('preferências: resumo e contas do Google só aceitam ligado ou desligado', async () => {
  const s = (await web('PATCH', '/api/me', { settings: { daily_brief: false, google: { mail: true, calendar: 'sim', token: 'x' } } })).user.settings;
  assert.equal(s.daily_brief, false);
  assert.deepEqual(s.google, { mail: true });
});

test('e-mails: fora do Claude, explica onde funciona', async () => {
  for (const text of ['tenho e-mails novos?', 'resuma meus emails']) {
    const r = await web('POST', '/api/command', { text });
    assert.match(r.results[0].message, /só funciona no Jarvis que abre dentro do Claude/, text);
  }
});
