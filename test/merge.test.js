// Mesclagem de dois aparelhos (versão dentro do Claude).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { MIGRATIONS } from '../server/db-util.js';
import { mergeInto } from '../web/src/claude/merge.js';

let SQL;
before(async () => { SQL = await initSqlJs(); });
const N = '2026-12-22T10:00:00.000Z';
function fresh() {
  const d = new SQL.Database();
  for (const m of MIGRATIONS) d.exec(m);
  d.run(`INSERT INTO users (id,email,name,password_hash,timezone,feed_token,created_at,settings_json) VALUES (1,'a@l','Edu','-','America/Sao_Paulo','x','${N}','{"theme":"dark"}')`);
  d.run(`INSERT INTO categories (id,user_id,kind,name,icon,color) VALUES (1,1,'expense','Outros','dots','#888')`);
  exp(d, 'Base', 1000);
  return d;
}
const exp = (d, text, c, charge = null) => d.run(`INSERT INTO expenses (user_id,description,amount_cents,category_id,date,charge_id,created_at,updated_at) VALUES (1,?,?,1,'2026-12-22',?,?,?)`, [text, c, charge, N, N]);
const copy = (d) => new SQL.Database(d.export());
const q = (d, sql) => (d.exec(sql)[0]?.values || []).map((v) => (v.length === 1 ? v[0] : v));

test('despesas criadas nos dois aparelhos com o mesmo número são mantidas', () => {
  const base = fresh(), a = copy(base), b = copy(base);
  exp(a, 'Celular', 500); exp(b, 'Computador', 700);
  mergeInto(base, a, b);
  assert.deepEqual(q(b, 'SELECT description FROM expenses ORDER BY description'), ['Base', 'Celular', 'Computador']);
});

test('alterações em campos diferentes do mesmo registro são combinadas', () => {
  const base = fresh(), a = copy(base), b = copy(base);
  a.run(`UPDATE expenses SET amount_cents=2000 WHERE id=1`);
  b.run(`UPDATE expenses SET description='Base editada' WHERE id=1`);
  a.run(`UPDATE users SET settings_json='{"theme":"light"}'`);
  b.run(`UPDATE users SET settings_json='{"theme":"dark","ai_mode":"claude"}'`);
  mergeInto(base, a, b);
  assert.deepEqual(q(b, 'SELECT description, amount_cents FROM expenses'), [['Base editada', 2000]]);
  assert.deepEqual(JSON.parse(q(b, 'SELECT settings_json FROM users')[0]), { theme: 'light', ai_mode: 'claude' });
});

test('apagar aqui apaga lá, a não ser que o outro aparelho tenha editado', () => {
  const base = fresh(); exp(base, 'Segunda', 300);
  const a = copy(base), b = copy(base);
  a.run('DELETE FROM expenses');
  b.run(`UPDATE expenses SET amount_cents=999 WHERE id=2`);
  mergeInto(base, a, b);
  assert.deepEqual(q(b, 'SELECT description, amount_cents FROM expenses'), [['Segunda', 999]]);
});

test('compromisso novo leva os lembretes juntos, mesmo mudando de número', () => {
  const base = fresh(), a = copy(base), b = copy(base);
  const ev = (d, t) => { d.run(`INSERT INTO events (user_id,title,date,time,start_utc,timezone,created_at,updated_at) VALUES (1,?,'2026-12-25','10:00',?,'America/Sao_Paulo',?,?)`, [t, N, N, N]); };
  ev(a, 'Dentista'); ev(b, 'Reunião');
  a.run(`INSERT INTO reminders (user_id,event_id,kind,fire_at,title,body) VALUES (1,1,'d1','${N}','t','b')`);
  mergeInto(base, a, b);
  assert.deepEqual(q(b, 'SELECT e.title FROM reminders r JOIN events e ON e.id=r.event_id'), ['Dentista']);
});

test('sem versão de base (primeira vez), junta sem duplicar categorias nem usuário', () => {
  const a = fresh(), b = fresh();
  exp(a, 'Só aqui', 100);
  mergeInto(null, a, b);
  assert.equal(q(b, 'SELECT COUNT(*) FROM users')[0], 1);
  assert.equal(q(b, 'SELECT COUNT(*) FROM categories')[0], 1);
  assert.ok(q(b, 'SELECT description FROM expenses').includes('Só aqui'));
});

test('a mesma cobrança paga em um aparelho e pendente no outro vira uma só, paga', () => {
  const base = fresh();
  base.run(`INSERT INTO recurrences (id,user_id,name,amount_cents,frequency,anchor_date,active_from,created_at,updated_at) VALUES (1,1,'Netflix',3990,'monthly','2026-12-22','2026-12-22','${N}','${N}')`);
  const a = copy(base), b = copy(base);
  a.run(`INSERT INTO recurrence_charges (id,recurrence_id,user_id,due_date,amount_cents,status,paid_at,expense_id) VALUES (1,1,1,'2026-12-22',3990,'paid','${N}',2)`);
  exp(a, 'Netflix', 3990, 1);
  b.run(`INSERT INTO recurrence_charges (id,recurrence_id,user_id,due_date,amount_cents) VALUES (1,1,1,'2026-12-22',3990)`);
  exp(b, 'Outro gasto', 100);
  mergeInto(base, a, b);
  assert.deepEqual(q(b, 'SELECT status, expense_id FROM recurrence_charges'), [['paid', 3]]);
  assert.deepEqual(q(b, 'SELECT id, description, charge_id FROM expenses WHERE id>1 ORDER BY id'), [[2, 'Outro gasto', null], [3, 'Netflix', 1]]);
});

test('valores guardados na mesma meta pelos dois aparelhos se somam, e metas novas são mantidas', () => {
  const goal = (d, name) => d.run(`INSERT INTO goals (user_id,name,target_cents,start_date,created_at,updated_at) VALUES (1,?,100000,'2026-12-22',?,?)`, [name, N, N]);
  const save = (d, id, c, key) => d.run(`INSERT INTO goal_moves (user_id,goal_id,amount_cents,date,client_id,created_at) VALUES (1,?,?,'2026-12-22',?,?)`, [id, c, key, N]);
  const base = fresh(); goal(base, 'Viagem');
  const a = copy(base), b = copy(base);
  save(a, 1, 1000, 'a1'); goal(a, 'Moto'); save(a, 2, 300, 'a2');
  save(b, 1, 2000, 'b1'); goal(b, 'Casa'); save(b, 2, 500, 'b2');
  mergeInto(base, a, b);
  assert.deepEqual(q(b, 'SELECT g.name, SUM(m.amount_cents) FROM goals g JOIN goal_moves m ON m.goal_id=g.id GROUP BY g.id ORDER BY g.name'), [['Casa', 500], ['Moto', 300], ['Viagem', 3000]]);
});
