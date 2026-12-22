// Metas de economia: comandos em português, cálculo do ritmo, execução, backup e proteção contra repetição.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DateTime } from 'luxon';

process.env.NODE_ENV = 'test';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'assist-goals-'));
process.env.ANTHROPIC_API_KEY = '';

const { openDb } = await import('../server/db.js');
const { buildApp } = await import('../server/app.js');
const { setNow } = await import('../server/time.js');
const { parseLocal } = await import('../server/nlp/parse-local.js');
const { goalPace } = await import('../server/goals.js');
const { isSureLocal } = await import('../server/nlp/brain.js');

const NOW = '2026-12-22T09:00:00-03:00';
const parse = (text, goals = []) => parseLocal(text, { timezone: 'America/Sao_Paulo', now: DateTime.fromISO(NOW), categories: ['Alimentação', 'Outros'], recurrences: [], goals }).actions[0];

let db, app, cookie;
const web = async (method, url, body) => {
  const r = await app.inject({ method, url, headers: { cookie, 'x-requested-with': 'fetch', ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined });
  return { status: r.statusCode, ...r.json() };
};
const say = async (text) => (await web('POST', '/api/command', { text })).results[0];
const run = async (action, confirmed = false) => (await web('POST', '/api/actions/execute', { action, confirmed })).result;

before(async () => {
  setNow(NOW);
  db = openDb(':memory:');
  app = await buildApp(db, { serveStatic: false });
  const r = await app.inject({ method: 'POST', url: '/api/auth/register', headers: { 'x-requested-with': 'fetch', 'content-type': 'application/json' }, payload: JSON.stringify({ email: 'eu@x.com', password: '12345678', name: 'Eduardo' }) });
  cookie = r.headers['set-cookie'].split(';')[0];
});
after(async () => { await app.close(); setNow(null); });

test('entende a criação de metas com valor, nome e prazo', () => {
  const cases = [
    ['Quero juntar 5 mil reais até dezembro para a viagem', 'Viagem', 5000, '2027-12-31'],
    ['crie uma meta de 3000 reais para a moto até junho', 'Moto', 3000, '2027-06-30'],
    ['Quero guardar 20 mil para comprar um carro em 2 anos', 'Carro', 20000, '2028-12-22'],
    ['nova meta: notebook, 4.500 reais em 10 meses', 'Notebook', 4500, '2027-10-22'],
    ['quero juntar R$ 1.000 para o Natal da família até 20 de dezembro de 2027', null, 1000, '2027-12-20'],
    ['quero economizar 2 mil reais até o fim do ano que vem para a reforma', 'Reforma', 2000, '2027-12-31'],
    ['quero juntar 6000 reais até 18/10/2027 para a viagem', 'Viagem', 6000, '2027-10-18'],
    ['criar meta reserva de emergência de 10 mil', 'Reserva de emergência', 10000, null],
  ];
  for (const [text, name, amount, date] of cases) {
    const a = parse(text);
    assert.equal(a.type, 'create_goal', text);
    if (name) assert.equal(a.name, name, text);
    assert.equal(a.amount, amount, text);
    if (name) assert.equal(a.date, date, text);
  }
});

test('meta incompleta pergunta o que falta', () => {
  assert.deepEqual(parse('quero juntar 5 mil reais').missing, ['name']);
  assert.deepEqual(parse('crie uma meta para a viagem').missing, ['amount']);
});

test('guardar, retirar, mudar, apagar e consultar', () => {
  const g = ['Viagem', 'Moto nova'];
  let a = parse('guardei 200 reais na meta viagem', g);
  assert.deepEqual([a.type, a.amount, a.target.text], ['save_goal', 200, 'Viagem']);
  assert.equal(parse('guardei 150 reais para a moto nova', g).target.text, 'Moto nova');
  a = parse('coloque 50 reais na meta da viagem', g);
  assert.deepEqual([a.type, a.amount, a.target.text], ['save_goal', 50, 'Viagem']);
  a = parse('guardei 300 reais', g);
  assert.deepEqual([a.type, a.target.text], ['save_goal', null]);
  a = parse('tirei 100 reais da meta viagem', g);
  assert.deepEqual([a.type, a.amount, a.target.text], ['withdraw_goal', 100, 'Viagem']);
  a = parse('mude a meta viagem para 6 mil reais', g);
  assert.deepEqual([a.type, a.changes.amount, a.target.text], ['update_goal', 6000, 'Viagem']);
  a = parse('apague a meta viagem', g);
  assert.deepEqual([a.type, a.target.text], ['delete_goal', 'Viagem']);
  for (const q of ['como estão minhas metas?', 'minhas metas', 'como anda a meta viagem', 'quanto falta para a viagem?', 'estou no caminho?']) assert.equal(parse(q, g).type, 'query_goals', q);
});

test('o que não é meta continua como antes', () => {
  const g = ['Viagem', 'Carro'];
  assert.equal(parse('gastei 200 reais na viagem', g).type, 'create_expense');
  assert.equal(parse('coloquei 50 reais de gasolina no carro', g).type === 'save_goal', false);
  assert.equal(parse('quero gastar no máximo 500 reais com comida', g).type === 'create_goal', false);
  assert.equal(parse('quanto gastei na viagem?', g).type, 'query_expenses');
  assert.equal(parse('marque reunião amanhã às 15h', g).type, 'create_event');
  assert.equal(parse('guarde que eu prefiro café sem açúcar', g).type, 'remember');
  assert.equal(parse('guardei 200 reais', []).type === 'save_goal', false);
  assert.equal(parse('me lembre de ligar para o banco amanhã às 10h', g).type, 'create_event');
});

test('pergunta sobre meta nunca vira registro', () => {
  const t = 'guardei 200 reais na meta viagem?';
  assert.equal(isSureLocal(t, [parse('guardei 200 reais na meta viagem', ['Viagem'])]), false);
});

test('ritmo: no começo não acusa atraso; depois compara com o esperado', () => {
  const g = { target_cents: 1200000, initial_cents: 0, start_date: '2026-01-01', deadline: '2026-12-31' };
  assert.equal(goalPace({ ...g, saved_cents: 0 }, '2026-01-20').state, 'ontrack');
  const late = goalPace({ ...g, saved_cents: 100000 }, '2026-04-05');
  assert.equal(late.state, 'behind');
  assert.ok(late.gap_cents > 190000 && late.gap_cents < 210000, String(late.gap_cents));
  assert.equal(goalPace({ ...g, saved_cents: 300000 }, '2026-04-05').state, 'ontrack');
  assert.equal(goalPace({ ...g, saved_cents: 1200000 }, '2026-04-05').state, 'done');
  assert.equal(goalPace({ ...g, saved_cents: 500 }, '2027-01-02').state, 'late');
  assert.equal(goalPace({ ...g, deadline: null, saved_cents: 0 }, '2026-04-05').state, 'open');
  // o que já estava guardado conta desde o início
  assert.equal(goalPace({ ...g, initial_cents: 600000, saved_cents: 600000 }, '2026-01-10').state, 'ontrack');
  // prazo hoje e metas de poucos dias não quebram a conta
  assert.equal(goalPace({ ...g, start_date: '2026-12-31', saved_cents: 0 }, '2026-12-31').state, 'ontrack');
});

test('conversa completa: criar, guardar, completar, desfazer e apagar com confirmação', async () => {
  let r = await say('Quero juntar 1.200 reais até dezembro para a viagem');
  assert.equal(r.kind, 'goal_created');
  assert.match(r.message, /Viagem: R\$\s0,00 de R\$\s1\.200,00 até 31 de dezembro de 2027 \(0%\)\. Você está no caminho: guarde R\$\s\d+,00 por mês\./);
  const id = r.data.goal.id;
  r = await say('guardei 200 reais na meta viagem');
  assert.equal(r.kind, 'goal_moved');
  assert.match(r.message, /R\$\s200,00 de R\$\s1\.200,00/);
  // não é despesa
  assert.equal((await web('GET', '/api/expenses')).expenses.length, 0);
  r = await run({ type: 'withdraw_goal', amount: 500, target_id: id });
  assert.equal(r, undefined); // recusado: não há tudo isso guardado
  r = await say('tirei 50 reais da meta viagem');
  assert.match(r.message, /R\$\s150,00 de/);
  await web('DELETE', `/api/goals/${id}/moves/${r.data.move.id}`);
  assert.equal((await web('GET', '/api/goals')).goals[0].saved_cents, 20000);
  // três meses depois, sem guardar mais nada: abaixo do ritmo, e o resumo do dia avisa
  setNow('2027-04-02T09:00:00-03:00');
  assert.match((await say('como estão minhas metas?')).message, /abaixo do ritmo/);
  assert.match((await say('bom dia')).message, /Sua meta Viagem está R\$\s\d+,\d\d abaixo do ritmo/);
  assert.equal((await web('GET', '/api/dashboard')).goals[0].state, 'behind');
  r = await say('guardei 1000 reais na viagem');
  assert.match(r.message, /Parabéns/);
  r = await say('apague a meta viagem');
  assert.equal(r.type, 'confirm');
  assert.equal((await web('GET', '/api/goals')).goals.length, 1);
  await run(r.action, true);
  assert.equal((await web('GET', '/api/goals')).goals.length, 0);
  await web('POST', `/api/goals/${id}/restore`);
  assert.equal((await web('GET', '/api/goals')).goals[0].saved_cents, 120000);
  setNow(NOW);
});

test('telas: valores inválidos, prazo no passado, nome repetido e envio repetido', async () => {
  assert.equal((await web('POST', '/api/goals', { name: 'Moto', target: '0' })).status, 400);
  assert.equal((await web('POST', '/api/goals', { name: '', target: '100' })).status, 400);
  assert.equal((await web('POST', '/api/goals', { name: 'Moto', target: '100', deadline: '2020-01-01' })).status, 400);
  const g = await web('POST', '/api/goals', { name: 'Moto', target: '8.000,00', deadline: '2027-12-01', saved: '500,00' });
  assert.equal(g.saved_cents, 50000);
  assert.equal((await web('POST', '/api/goals', { name: 'moto', target: '100' })).status, 400);
  for (let i = 0; i < 2; i++) await web('POST', `/api/goals/${g.id}/moves`, { amount: '100,00', client_id: 'x1' });
  assert.equal((await web('GET', '/api/goals')).goals.find((x) => x.id === g.id).saved_cents, 60000);
  assert.equal((await web('PATCH', `/api/goals/${g.id}`, { target: '9.000,00' })).target_cents, 900000);
});

test('backup leva as metas e o que foi guardado', async () => {
  const before = (await web('GET', '/api/goals')).goals;
  const data = JSON.parse((await app.inject({ method: 'GET', url: '/api/backup', headers: { cookie } })).body);
  await web('DELETE', `/api/goals/${before[0].id}`);
  await web('POST', '/api/restore', { confirm: 'RESTAURAR', data });
  const after = (await web('GET', '/api/goals')).goals;
  assert.deepEqual(after.map((g) => [g.name, g.saved_cents]), before.map((g) => [g.name, g.saved_cents]));
});
