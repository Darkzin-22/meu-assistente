// Junta as alterações de dois aparelhos (mesclagem de três vias, linha a linha e coluna a coluna).
//   base   = última versão sincronizada neste aparelho
//   local  = base + o que foi feito aqui
//   remote = base + o que foi feito no outro aparelho (é alterado e vira o resultado)
// Nada é descartado em silêncio: registros criados nos dois lados são mantidos, com novos números quando coincidem.

const TABLES = ['users', 'categories', 'recurrences', 'recurrence_charges', 'expenses', 'incomes', 'accounts', 'events', 'reminders', 'memories', 'goals', 'goal_moves', 'commands', 'audit_log'];

function all(db, sql, params = []) {
  const st = db.prepare(sql);
  const out = [];
  try { st.bind(params); while (st.step()) out.push(st.getAsObject()); } finally { st.free(); }
  return out;
}
const hasTable = (db, t) => all(db, `SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`, [t]).length > 0;
const byId = (rows) => new Map(rows.map((r) => [r.id, r]));

function uniqueKeys(db, table) {
  return all(db, `PRAGMA index_list(${table})`).filter((i) => i.unique)
    .map((i) => all(db, `PRAGMA index_info(${i.name})`).map((c) => c.name));
}

/** Configurações (JSON): junta chave por chave, em vez de escolher um lado inteiro. */
function mergeJson(b, l, r) {
  try {
    const [bo, lo, ro] = [b, l, r].map((x) => JSON.parse(x || '{}'));
    const out = { ...ro };
    for (const k of new Set([...Object.keys(bo), ...Object.keys(lo)])) {
      if (JSON.stringify(bo[k]) === JSON.stringify(lo[k])) continue;
      if (lo[k] === undefined) delete out[k]; else out[k] = lo[k];
    }
    return JSON.stringify(out);
  } catch { return l; }
}

export function mergeInto(base, local, remote) {
  const ids = {}; // tabela → (id local → id no resultado)
  const stats = { added: 0, changed: 0, removed: 0 };
  remote.run('PRAGMA foreign_keys = OFF');
  remote.run('BEGIN');
  try {
    for (const t of TABLES) {
      if (!hasTable(local, t) || !hasTable(remote, t)) continue;
      const map = (ids[t] = new Map());
      const B = base && hasTable(base, t) ? byId(all(base, `SELECT * FROM ${t}`)) : new Map();
      const L = byId(all(local, `SELECT * FROM ${t} ORDER BY id`));
      const R = byId(all(remote, `SELECT * FROM ${t}`));
      const cols = all(remote, `PRAGMA table_info(${t})`).map((c) => c.name).filter((c) => c !== 'id');
      const fk = Object.fromEntries(all(remote, `PRAGMA foreign_key_list(${t})`).map((f) => [f.from, f.table]));
      const uniq = uniqueKeys(remote, t);
      const val = (row, c) => (fk[c] && row[c] !== null ? ids[fk[c]]?.get(row[c]) ?? row[c] : row[c] ?? null);
      const update = (id, patch) => {
        const keys = Object.keys(patch);
        if (!keys.length) return false;
        try { remote.run(`UPDATE ${t} SET ${keys.map((k) => `${k}=?`).join(', ')} WHERE id=?`, [...keys.map((k) => patch[k]), id]); return true; } catch { return false; }
      };

      for (const [id, l] of L) {
        const b = B.get(id);
        if (b) {
          map.set(id, id);
          const r = R.get(id);
          if (!r) continue; // apagado no outro aparelho
          const patch = {};
          for (const c of cols) if (l[c] !== b[c]) patch[c] = t === 'users' && c === 'settings_json' ? mergeJson(b[c], l[c], r[c]) : val(l, c);
          if (update(id, patch)) stats.changed++;
          continue;
        }
        // Criado neste aparelho
        const row = Object.fromEntries(cols.map((c) => [c, val(l, c)]));
        const twin = uniq.map((keys) => (keys.some((k) => row[k] === null || row[k] === undefined) ? null : all(remote, `SELECT * FROM ${t} WHERE ${keys.map((k) => `${k}=?`).join(' AND ')}`, keys.map((k) => row[k]))[0])).find(Boolean)
          || (t === 'users' ? R.get(id) : null);
        if (twin) {
          map.set(id, twin.id);
          // O mesmo registro foi criado nos dois lados (ex.: a cobrança do dia): "pago" vale mais que "pendente".
          if (t === 'recurrence_charges' && twin.status === 'pending' && row.status !== 'pending') update(twin.id, row);
          continue;
        }
        remote.run(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => row[c]));
        map.set(id, all(remote, 'SELECT last_insert_rowid() AS id')[0].id);
        stats.added++;
      }
      // Apagado aqui: só apaga lá se o outro aparelho não mexeu no registro.
      for (const [id, b] of B) {
        const r = R.get(id);
        if (!L.has(id) && r && cols.every((c) => r[c] === b[c])) { remote.run(`DELETE FROM ${t} WHERE id=?`, [id]); stats.removed++; }
      }
    }
    // A cobrança guarda o número do lançamento que a pagou, que pode ter mudado.
    remote.run(`UPDATE recurrence_charges SET expense_id=(SELECT e.id FROM expenses e WHERE e.charge_id=recurrence_charges.id) WHERE EXISTS (SELECT 1 FROM expenses e WHERE e.charge_id=recurrence_charges.id)`);
    remote.run('COMMIT');
  } catch (err) {
    remote.run('ROLLBACK');
    throw err;
  } finally {
    remote.run('PRAGMA foreign_keys = ON');
  }
  return stats;
}
