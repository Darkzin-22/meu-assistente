// Metas de economia: quanto juntar, até quando, e se o ritmo está bom.
// Guardar numa meta não é gasto: não entra nas despesas nem mexe no saldo informado.
import { DateTime } from 'luxon';
import { AppError, notFound } from './errors.js';
import { norm } from './categories.js';
import { nowUtcIso, today, isValidDate } from './time.js';
import { audit } from './db-util.js';
import { brl, toCents } from './money.js';

const MAX_ACTIVE = 30;
const MONTH = 30.44; // dias, em média
const daysBetween = (a, b) => Math.round(DateTime.fromISO(b, { zone: 'utc' }).diff(DateTime.fromISO(a, { zone: 'utc' }), 'days').days);
/** Arredonda para cima em reais inteiros: "guarde R$ 417,00 por mês". */
const upToReal = (cents) => Math.ceil(cents / 100) * 100;

/**
 * Situação de uma meta em um dia: done | late | behind | ontrack | open (sem prazo).
 * O esperado sobe em parcelas (mês a mês, ou semana a semana em metas curtas): quem guarda uma vez por mês não fica "atrasado" no meio do mês.
 */
export function goalPace({ target_cents, initial_cents = 0, saved_cents, start_date, deadline }, t) {
  const remaining_cents = Math.max(0, target_cents - saved_cents);
  const pct = Math.min(1, saved_cents / target_cents);
  const base = { pct, remaining_cents, gap_cents: 0, per: null, per_cents: null, days_left: null };
  if (!remaining_cents) return { ...base, state: 'done' };
  if (!deadline) return { ...base, state: 'open' };
  const left = daysBetween(t, deadline);
  if (left < 0) return { ...base, state: 'late', days_left: left, gap_cents: remaining_cents };
  const span = daysBetween(start_date, deadline);
  const total = Math.max(1, span);
  const step = total >= 60 ? MONTH : total >= 14 ? 7 : total;
  const steps = Math.floor(Math.max(0, span - left) / step + 1e-9);
  const expected = initial_cents + Math.max(0, target_cents - initial_cents) * Math.min(1, (steps * step) / total);
  const gap = Math.round(expected - saved_cents);
  const per = left > 45 ? 'month' : left > 7 ? 'week' : null;
  const times = per === 'month' ? Math.max(1, Math.round(left / MONTH)) : per === 'week' ? Math.max(1, Math.round(left / 7)) : 1;
  const behind = gap > Math.max(100, target_cents * 0.01); // diferença mínima: 1% da meta
  return { ...base, state: behind ? 'behind' : 'ontrack', gap_cents: behind ? gap : 0, per, per_cents: per ? upToReal(remaining_cents / times) : remaining_cents, days_left: left };
}

const deadlineLabel = (d) => DateTime.fromISO(d).setLocale('pt-BR').toFormat("d 'de' LLLL 'de' yyyy");

/** Conselho curto sobre o ritmo ("Você está no caminho: guarde R$ 417,00 por mês."). */
export function paceText(g) {
  const each = g.per === 'month' ? `guarde ${brl(g.per_cents)} por mês` : g.per === 'week' ? `guarde ${brl(g.per_cents)} por semana` : `faltam ${brl(g.remaining_cents)}${g.days_left === 0 ? ' e o prazo é hoje' : g.days_left > 0 ? ` e ${g.days_left === 1 ? 'resta 1 dia' : `restam ${g.days_left} dias`}` : ''}`;
  if (g.state === 'done') return 'Meta alcançada.';
  if (g.state === 'open') return `Faltam ${brl(g.remaining_cents)}.`;
  if (g.state === 'late') return `O prazo passou e ainda faltam ${brl(g.remaining_cents)}.`;
  if (g.state === 'behind') return `Você está ${brl(g.gap_cents)} abaixo do ritmo. Para chegar a tempo, ${each}.`;
  return `Você está no caminho: ${each}.`;
}
export function goalLine(g) {
  return `${g.name}: ${brl(g.saved_cents)} de ${brl(g.target_cents)}${g.deadline ? ` até ${deadlineLabel(g.deadline)}` : ''} (${Math.floor(g.pct * 100)}%). ${paceText(g)}`;
}

const SELECT = `SELECT g.*, g.initial_cents + COALESCE((SELECT SUM(m.amount_cents) FROM goal_moves m WHERE m.goal_id=g.id), 0) AS saved_cents FROM goals g`;
const withPace = (g, t) => { const x = { ...g, ...goalPace(g, t) }; return { ...x, pace_text: paceText(x) }; };

export function listGoals(db, user) {
  const t = today(user.timezone);
  const order = { late: 0, behind: 1, ontrack: 2, open: 3, done: 4 };
  return db.prepare(`${SELECT} WHERE g.user_id=? AND g.deleted_at IS NULL ORDER BY g.id`).all(user.id)
    .map((g) => withPace(g, t))
    .sort((a, b) => order[a.state] - order[b.state] || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')));
}

export function getGoal(db, user, id, { deleted = false } = {}) {
  const g = db.prepare(`${SELECT} WHERE g.id=? AND g.user_id=?`).get(id, user.id);
  if (!g || (g.deleted_at && !deleted)) return null;
  return withPace(g, today(user.timezone));
}
const need = (db, user, id, opts) => { const g = getGoal(db, user, id, opts); if (!g) throw notFound('Meta'); return g; };

const cleanName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
const MAX_CENTS = 1e11; // um bilhão de reais: acima disso é erro de digitação
function checkAmount(cents, what) {
  if (!Number.isInteger(cents) || cents <= 0 || cents > MAX_CENTS) throw new AppError(`Informe ${what} válido.`);
  return cents;
}
function checkDeadline(date, user) {
  if (date === null || date === undefined || date === '') return null;
  if (!isValidDate(date)) throw new AppError('Prazo inválido.');
  if (date < today(user.timezone)) throw new AppError('O prazo da meta precisa ser uma data futura.');
  return date;
}
function checkFree(db, user, name, exceptId = null) {
  if (name.length < 2) throw new AppError('Dê um nome para a meta.');
  if (listGoals(db, user).some((g) => g.id !== exceptId && norm(g.name) === norm(name))) throw new AppError(`Você já tem uma meta chamada "${name}".`);
}

export function createGoal(db, user, { name, target_cents, deadline = null, initial_cents = 0 }, source = 'manual') {
  name = cleanName(name);
  checkFree(db, user, name);
  checkAmount(target_cents, 'um valor');
  if (!Number.isInteger(initial_cents) || initial_cents < 0 || initial_cents > MAX_CENTS) throw new AppError('Valor já guardado inválido.');
  if (listGoals(db, user).filter((g) => g.state !== 'done').length >= MAX_ACTIVE) throw new AppError(`Você já tem ${MAX_ACTIVE} metas em andamento.`);
  const at = nowUtcIso();
  const r = db.prepare(`INSERT INTO goals (user_id, name, target_cents, initial_cents, start_date, deadline, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(user.id, name, target_cents, initial_cents, today(user.timezone), checkDeadline(deadline, user), at, at);
  const goal = need(db, user, Number(r.lastInsertRowid));
  audit(db, user.id, 'goal', goal.id, 'create', null, { name, target_cents, deadline: goal.deadline }, source);
  return goal;
}

export function updateGoal(db, user, id, patch, source = 'manual') {
  const before = need(db, user, id);
  const next = { name: before.name, target_cents: before.target_cents, deadline: before.deadline };
  if (patch.name !== undefined) { next.name = cleanName(patch.name); checkFree(db, user, next.name, id); }
  if (patch.target_cents !== undefined) next.target_cents = checkAmount(patch.target_cents, 'um valor');
  if (patch.deadline !== undefined && patch.deadline !== before.deadline) next.deadline = checkDeadline(patch.deadline, user);
  db.prepare(`UPDATE goals SET name=?, target_cents=?, deadline=?, updated_at=? WHERE id=?`).run(next.name, next.target_cents, next.deadline, nowUtcIso(), id);
  audit(db, user.id, 'goal', id, 'update', { name: before.name, target_cents: before.target_cents, deadline: before.deadline }, next, source);
  return need(db, user, id);
}

/** Exclusão recuperável (o que foi guardado continua registrado). */
export function deleteGoal(db, user, id, source = 'manual') {
  const g = need(db, user, id);
  db.prepare(`UPDATE goals SET deleted_at=?, updated_at=? WHERE id=?`).run(nowUtcIso(), nowUtcIso(), id);
  audit(db, user.id, 'goal', id, 'delete', { name: g.name, target_cents: g.target_cents, saved_cents: g.saved_cents }, null, source);
  return { ok: true, goal: g };
}
export function restoreGoal(db, user, id) {
  const g = need(db, user, id, { deleted: true });
  if (!g.deleted_at) return g;
  checkFree(db, user, g.name, id);
  db.prepare(`UPDATE goals SET deleted_at=NULL, updated_at=? WHERE id=?`).run(nowUtcIso(), id);
  audit(db, user.id, 'goal', id, 'restore', null, { name: g.name });
  return need(db, user, id);
}

/** Guarda (valor positivo) ou retira (negativo). client_id evita registrar duas vezes o mesmo envio. */
export function moveGoal(db, user, id, { amount_cents, date = null, client_id = null }, source = 'manual') {
  if (client_id) {
    const prev = db.prepare(`SELECT * FROM goal_moves WHERE user_id=? AND client_id=?`).get(user.id, client_id);
    if (prev) return { goal: need(db, user, prev.goal_id), move: prev, duplicated: true };
  }
  const g = need(db, user, id);
  if (!Number.isInteger(amount_cents) || !amount_cents || Math.abs(amount_cents) > MAX_CENTS) throw new AppError('Informe um valor válido.');
  if (amount_cents < 0 && g.saved_cents + amount_cents < 0) throw new AppError(`Você tem ${brl(g.saved_cents)} guardados em ${g.name}. Não dá para retirar mais que isso.`);
  const when = date && isValidDate(date) ? date : today(user.timezone);
  const r = db.prepare(`INSERT INTO goal_moves (user_id, goal_id, amount_cents, date, source, client_id, created_at) VALUES (?,?,?,?,?,?,?)`)
    .run(user.id, id, amount_cents, when, source, client_id, nowUtcIso());
  const move = db.prepare(`SELECT * FROM goal_moves WHERE id=?`).get(Number(r.lastInsertRowid));
  audit(db, user.id, 'goal', id, amount_cents > 0 ? 'save' : 'withdraw', null, { name: g.name, amount_cents }, source);
  return { goal: need(db, user, id), move, just_done: g.state !== 'done' && amount_cents > 0 && g.saved_cents + amount_cents >= g.target_cents };
}
export function listMoves(db, user, id) {
  need(db, user, id);
  return db.prepare(`SELECT id, amount_cents, date, source FROM goal_moves WHERE goal_id=? AND user_id=? ORDER BY date DESC, id DESC LIMIT 200`).all(id, user.id);
}
export function deleteMove(db, user, id, moveId) {
  const g = need(db, user, id);
  const m = db.prepare(`SELECT * FROM goal_moves WHERE id=? AND goal_id=? AND user_id=?`).get(moveId, id, user.id);
  if (!m) throw notFound('Lançamento');
  if (g.saved_cents - m.amount_cents < 0) throw new AppError('Desfaça primeiro as retiradas feitas depois desse valor.');
  db.prepare(`DELETE FROM goal_moves WHERE id=?`).run(moveId);
  audit(db, user.id, 'goal', id, 'undo', { name: g.name, amount_cents: m.amount_cents }, null);
  return { goal: need(db, user, id) };
}

/** Procura pelo nome; sem nome, devolve as metas em andamento. */
export function findGoals(db, user, text) {
  const all = listGoals(db, user);
  const n = norm(text || '').trim();
  if (!n) return all.filter((g) => g.state !== 'done');
  const exact = all.filter((g) => norm(g.name) === n);
  if (exact.length) return exact;
  const words = n.split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['meta', 'metas', 'para', 'pra', 'minha', 'das', 'dos'].includes(w));
  if (!words.length) return all.filter((g) => g.state !== 'done');
  return all.filter((g) => { const gn = norm(g.name); return words.every((w) => gn.includes(w)); });
}

/** Metas que pedem atenção agora, e uma frase para o resumo do dia. */
export const goalsNeedingCare = (goals) => goals.filter((g) => g.state === 'behind' || g.state === 'late');
export function goalsBriefing(goals) {
  const care = goalsNeedingCare(goals);
  if (care.length) return care.slice(0, 2).map((g) => (g.state === 'late' ? `O prazo da meta ${g.name} passou e faltam ${brl(g.remaining_cents)}.` : `Sua meta ${g.name} está ${brl(g.gap_cents)} abaixo do ritmo.`)).join(' ');
  const on = goals.filter((g) => g.state === 'ontrack');
  if (on.length === 1) return `Sua meta ${on[0].name} está no caminho, com ${Math.floor(on[0].pct * 100)}%.`;
  return on.length ? `Suas ${on.length} metas estão no caminho.` : '';
}

/** Campos vindos das telas (valores em reais) → formato das funções acima. */
export function goalInput(b = {}) {
  const out = {};
  if (b.name !== undefined) out.name = b.name;
  if (b.target !== undefined) out.target_cents = toCents(b.target);
  if (b.deadline !== undefined) out.deadline = b.deadline || null;
  if (b.saved !== undefined && b.saved !== '' && b.saved !== null) out.initial_cents = toCents(b.saved);
  return out;
}
export function moveInput(b = {}) {
  const cents = toCents(b.amount);
  return { amount_cents: b.withdraw === true ? -Math.abs(cents || 0) : cents, date: b.date || null, client_id: b.client_id || null };
}
