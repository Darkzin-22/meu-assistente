// Memórias do Jarvis: fatos curtos que o usuário pediu para lembrar. Ficam no mesmo banco dos outros dados.
import { AppError, notFound } from './errors.js';
import { norm } from './categories.js';
import { nowUtcIso } from './time.js';
import { audit } from './db-util.js';

const MAX = 100;

export function listMemories(db, userId) {
  return db.prepare(`SELECT id, text, created_at FROM memories WHERE user_id=? ORDER BY id DESC`).all(userId);
}

export function addMemory(db, user, text, source = 'text') {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (t.length < 3) throw new AppError('O que você quer que eu lembre?');
  // Senhas e números longos (cartão, documento, conta) não devem ficar guardados aqui.
  if (/\bsenhas?\b|\bcvv\b|\bpin\b/i.test(t) || /(?:\d[\s.-]?){9,}/.test(t)) throw new AppError('Por segurança, não guardo senhas nem números de documentos ou cartões.');
  const same = listMemories(db, user.id).find((m) => norm(m.text) === norm(t));
  if (same) return { memory: same, already: true };
  if (listMemories(db, user.id).length >= MAX) throw new AppError(`Já guardo ${MAX} lembranças. Apague alguma em Ajustes para abrir espaço.`);
  const r = db.prepare(`INSERT INTO memories (user_id, text, created_at) VALUES (?,?,?)`).run(user.id, t, nowUtcIso());
  const memory = { id: Number(r.lastInsertRowid), text: t };
  audit(db, user.id, 'memory', memory.id, 'create', null, memory, source);
  return { memory, already: false };
}

export function deleteMemory(db, user, id, source = 'manual') {
  const m = db.prepare(`SELECT id, text FROM memories WHERE id=? AND user_id=?`).get(id, user.id);
  if (!m) throw notFound('Lembrança');
  db.prepare(`DELETE FROM memories WHERE id=?`).run(id);
  audit(db, user.id, 'memory', id, 'delete', m, null, source);
  return { ok: true, memory: m };
}

/** Procura por palavras: todas as palavras relevantes precisam aparecer. */
export function findMemories(db, userId, text) {
  const words = norm(text || '').split(/\s+/).filter((w) => w.length > 2);
  if (!words.length) return [];
  return listMemories(db, userId).filter((m) => { const n = norm(m.text); return words.every((w) => n.includes(w)); });
}
