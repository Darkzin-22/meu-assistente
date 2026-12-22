// Testa o caminho da IA (Claude) contra um servidor local que imita a API de Mensagens.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let mode = 'ok';
let lastBody = null;
const srv = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    lastBody = JSON.parse(b || '{}');
    if (mode === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } })); }
    const lastMsg = String(lastBody.messages?.at(-1)?.content || '');
    const said = lastMsg.split('Mensagem do usuário:').pop();
    const reply = (obj) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: lastBody.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(obj) }] }));
    };
    const blank = { type: 'clarify', description: null, amount: null, category: null, date: null, installments: null, title: null, time: null, duration_min: null, location: null, name: null, frequency: null, interval: null, day_of_month: null, month: null, start_date: null, kind: null, direction: null, target: null, changes: null, period: null, within_days: null, text: null, question: null, missing: null };
    if (mode === 'broken') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: lastBody.model, stop_reason: 'schema_enforcement_failed', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: '{"reply": "cort' }] })); }
    if (/capital/.test(said)) return reply({ reply: 'Camberra é a capital da Austrália, senhor.', web_query: null, actions: [] });
    if (/alérgico/.test(said)) return reply({ reply: 'Certo, vou guardar isso.', web_query: null, actions: [{ ...blank, type: 'remember', text: 'É alérgico a camarão' }] });
    const pastel = { ...blank, type: 'create_expense', description: 'Pastel', amount: 12.5, category: 'Alimentação', date: '2026-11-23' };
    // A segunda é válida para o esquema, mas com data fora do formato → descartada.
    reply({ reply: 'Certo, vou anotar o pastel.', web_query: null, actions: [pastel, { ...pastel, description: 'Inválida', date: 'amanhã' }] });
  });
});

let db, user, runCommand;
before(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${srv.address().port}`;
  process.env.ANTHROPIC_API_KEY = 'sk-teste';
  process.env.AI_EFFORT = 'low';
  delete process.env.AI_MODEL; // usa o padrão do projeto
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'assist-llm-'));
  const { openDb } = await import('../server/db.js');
  const auth = await import('../server/auth.js');
  ({ runCommand } = await import('../server/nlp/execute.js'));
  (await import('../server/time.js')).setNow('2026-11-23T09:00:00-03:00');
  db = openDb(':memory:');
  user = await auth.register(db, { email: 'a@b.com', password: '12345678' });
});
after(() => srv.close());

test('comando interpretado pelo Claude e validado antes de executar', async () => {
  const r = await runCommand(db, user, 'comi um pastel de doze e cinquenta');
  assert.equal(r.engine, 'claude', r.fallback_reason);
  assert.equal(r.results.length, 1); // a ação inválida foi descartada
  assert.equal(r.results[0].data.expenses[0].amount_cents, 1250);
  assert.equal(lastBody.model, 'claude-opus-5-6');
  assert.equal(r.ack, 'Certo, vou anotar o pastel.');
  assert.equal(lastBody.output_config.effort, 'low');
  assert.equal(lastBody.output_config.format.type, 'json_schema');
  assert.equal(lastBody.fallbacks, 'default');
  assert.match(lastBody.messages[0].content, /Hoje é 2026-11-23/);
});

test('modo automático: comando simples responde na hora, sem gastar IA', async () => {
  lastBody = null;
  const r = await runCommand(db, user, 'Gastei 80 reais com gasolina.');
  assert.equal(r.engine, 'local');
  assert.equal(r.fallback_reason, null);
  assert.equal(r.results[0].data.expenses[0].category_name, 'Transporte e combustível');
  assert.equal(lastBody, null);
});

test('modo IA: falha da IA → usa o interpretador local e guarda o motivo', async () => {
  mode = 'fail';
  const r = await runCommand(db, { ...user, settings: { ...user.settings, ai_mode: 'claude' } }, 'Gastei 15 reais no café.');
  assert.equal(r.engine, 'local');
  assert.ok(r.fallback_reason);
  assert.equal(r.results[0].data.expenses[0].amount_cents, 1500);
});

test('IA fora do ar numa conversa → diz a verdade em vez de ficar mudo', async () => {
  for (const m of ['fail', 'broken']) {
    mode = m;
    const r = await runCommand(db, user, 'Qual a capital da Austrália?');
    assert.equal(r.results.length, 1);
    assert.match(r.results[0].message, /A IA não respondeu agora/);
  }
});

test('pergunta geral → conversa no estilo Jarvis, com os dados do usuário e a conversa recente', async () => {
  mode = 'ok';
  const r = await runCommand(db, user, 'Qual a capital da Austrália?');
  assert.equal(r.engine, 'claude');
  assert.equal(r.results[0].type, 'answer');
  assert.equal(r.results[0].kind, 'chat');
  assert.match(r.results[0].message, /Camberra/);
  assert.match(lastBody.system, /Você é o Jarvis/);
  await runCommand(db, user, 'E a capital da Nova Zelândia?');
  const ctx = lastBody.messages.at(-1).content;
  assert.match(ctx, /Conversa recente:[\s\S]*Usuário: Qual a capital da Austrália\?\nJarvis: Camberra/);
  assert.match(ctx, /neste mês: gastou R\$\s?107,50/);
});

test('memória: guarda, usa no contexto, não duplica, recusa senha e só esquece com confirmação', async () => {
  const r = await runCommand(db, user, 'Lembre que sou alérgico a camarão');
  assert.equal(r.results[0].kind, 'memory_created');
  await runCommand(db, user, 'Qual a capital da Austrália?');
  assert.match(lastBody.messages.at(-1).content, /O que você já sabe sobre o usuário: É alérgico a camarão/);
  const { executeAction } = await import('../server/nlp/execute.js');
  assert.equal(executeAction(db, user, { type: 'remember', text: 'é alérgico a camarão' }).kind, 'memory_known');
  assert.throws(() => executeAction(db, user, { type: 'remember', text: 'A senha do banco é 1234' }), /Por segurança/);
  const ask = executeAction(db, user, { type: 'forget', text: 'camarão' });
  assert.equal(ask.type, 'confirm');
  assert.equal(executeAction(db, user, ask.action, { confirmed: true }).kind, 'memory_deleted');
  assert.match(executeAction(db, user, { type: 'query_memories' }).message, /Ainda não guardei nada/);
});
