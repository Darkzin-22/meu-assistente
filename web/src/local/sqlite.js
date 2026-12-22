// SQLite rodando no navegador (sql.js/WebAssembly), com a mesma interface do better-sqlite3 usado no servidor.
// O banco inteiro é salvo no IndexedDB do aparelho após cada alteração.
import initSqlJs from 'sql.js';
import * as wasm from 'virtual:sql-wasm';
import { MIGRATIONS } from '../../../server/db-util.js';
import { IN_CLAUDE } from '../claude/bridge.js';

const IDB_NAME = 'meu-assistente';
const IDB_STORE = 'db';
const IDB_KEY = 'principal';

function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(IDB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(IDB_STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbGet() {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY);
    tx.onsuccess = () => resolve(tx.result || null);
    tx.onerror = () => reject(tx.error);
  });
}
async function idbPut(bytes) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const clean = (params) => params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const flat = (params) => (params.length === 1 && Array.isArray(params[0]) ? params[0] : params);

/** Adaptador: expõe prepare().run/get/all, transaction, exec e pragma como o better-sqlite3. */
class Db {
  constructor(raw) {
    this.raw = raw;
    this.depth = 0;
    this.dirty = false;
  }
  prepare(sql) {
    const raw = this.raw;
    const self = this;
    return {
      run(...p) {
        raw.run(sql, clean(flat(p)));
        const changes = raw.getRowsModified();
        const id = raw.exec('SELECT last_insert_rowid() AS id')[0].values[0][0];
        if (changes) self.dirty = true;
        return { changes, lastInsertRowid: id };
      },
      get(...p) {
        const st = raw.prepare(sql);
        try {
          st.bind(clean(flat(p)));
          return st.step() ? st.getAsObject() : undefined;
        } finally { st.free(); }
      },
      all(...p) {
        const st = raw.prepare(sql);
        const rows = [];
        try {
          st.bind(clean(flat(p)));
          while (st.step()) rows.push(st.getAsObject());
        } finally { st.free(); }
        return rows;
      },
    };
  }
  exec(sql) {
    this.raw.exec(sql);
    this.dirty = true;
  }
  pragma(s, opts = {}) {
    const res = this.raw.exec(`PRAGMA ${s}`);
    if (opts.simple) return res[0]?.values[0]?.[0];
    return res;
  }
  transaction(fn) {
    return (...args) => {
      const sp = `sp${this.depth}`;
      this.raw.exec(this.depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
      this.depth++;
      try {
        const r = fn(...args);
        this.depth--;
        this.raw.exec(this.depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
        // run() e exec() já marcam o que mudou: uma transação sem mudança não conta como alteração.
        return r;
      } catch (err) {
        this.depth--;
        this.raw.exec(this.depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw err;
      }
    };
  }
  /** Cópia do banco. O sql.js reabre o banco ao exportar, o que desliga as chaves estrangeiras: religa. */
  bytes() {
    const b = this.raw.export();
    this.raw.exec('PRAGMA foreign_keys = ON');
    return b;
  }
  /** Grava no aparelho (se houve mudança). */
  async save(force = false) {
    if (!this.dirty && !force) return;
    this.dirty = false;
    await idbPut(this.bytes());
  }
}

/** Cria as tabelas que faltam (as mesmas migrações do servidor). */
function migrate(db) {
  db.raw.exec('PRAGMA foreign_keys = ON');
  const version = db.pragma('user_version', { simple: true }) || 0;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.raw.exec(MIGRATIONS[v]);
      db.raw.exec(`PRAGMA user_version = ${v + 1}`);
      db.dirty = true;
    })();
  }
  return version < MIGRATIONS.length;
}

let engine = null;
const loadEngine = () => (engine ||= initSqlJs(wasm.binary ? { wasmBinary: wasm.binary } : { locateFile: () => wasm.url }).catch((err) => { engine = null; throw err; }));

let ready = null;
export function openLocalDb() {
  ready ||= (IN_CLAUDE ? openSynced() : openDevice()).catch((err) => { ready = null; throw err; });
  return ready;
}

/** Versão do site: o banco fica só neste aparelho. */
async function openDevice() {
  const SQL = await loadEngine();
  const saved = await idbGet();
  const db = new Db(saved ? new SQL.Database(new Uint8Array(saved)) : new SQL.Database());
  migrate(db);
  // Pede ao navegador para não apagar os dados por falta de espaço.
  navigator.storage?.persist?.().catch(() => {});
  // Salva ao sair do app (garantia extra além do salvamento após cada alteração).
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') db.save(); });
  await db.save(!saved);
  return db;
}

/** Versão dentro do Claude: o banco acompanha o usuário em todos os aparelhos. */
async function openSynced() {
  const [{ Cloud, announce }, { mergeInto }, SQL] = await Promise.all([import('../claude/sync.js'), import('../claude/merge.js'), loadEngine()]);
  const cloud = await Cloud.connect().catch(() => { throw new Error('Ainda não consegui abrir seus dados. Confira a internet e tente de novo.'); });
  // Cópia neste aparelho: { bytes, base, rev, pending }. Pode não existir (alguns navegadores bloqueiam).
  let kept = null;
  try { kept = await idbGet(); } catch { kept = null; }
  if (kept && !kept.bytes) kept = null;

  const open = (bytes) => { const d = new Db(bytes ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database()); migrate(d); return d; };
  let base = kept?.base || null;
  let rev = kept?.rev || null;
  let pending = Boolean(kept?.pending);

  const db = open(kept?.bytes);
  const swap = (bytes) => { const old = db.raw; db.raw = new SQL.Database(new Uint8Array(bytes)); db.dirty = false; migrate(db); old.close(); };
  /** Junta o que mudou aqui com a versão que veio de outro aparelho. */
  const combine = (remoteBytes) => {
    const mine = open(db.bytes());
    const from = base ? open(base) : null;
    const target = open(remoteBytes);
    mergeInto(from?.raw || null, mine.raw, target.raw);
    swap(target.bytes());
    for (const d of [mine, from, target]) d?.raw.close();
  };

  if (cloud) {
    let head;
    try { head = await cloud.head(); } catch { if (!kept) throw new Error('Ainda não consegui abrir seus dados. Confira a internet e tente de novo.'); }
    if (head && head.rev !== rev) {
      const remote = await cloud.pull(head);
      if (pending) combine(remote.bytes); else swap(remote.bytes);
      base = remote.bytes; rev = remote.rev;
    }
  }

  const keep = async (bytes) => { try { await idbPut({ bytes, base, rev, pending }); } catch { /* sem armazenamento no aparelho */ } };
  let timer = 0, running = null, failures = 0;

  async function flush() {
    if (!cloud || !pending) return;
    running ||= (async () => {
      announce('saving');
      try {
        await cloud.lock();
        const head = await cloud.head();
        if (head && head.rev !== rev) {
          const remote = await cloud.pull(head);
          combine(remote.bytes);
          base = remote.bytes; rev = remote.rev;
          window.dispatchEvent(new CustomEvent('assist:remote'));
        }
        const bytes = db.bytes();
        pending = false;
        rev = await cloud.push(bytes, head ? rev : null);
        base = bytes;
        failures = 0;
        await keep(db.bytes());
        announce(pending ? 'saving' : 'saved');
      } catch (err) {
        pending = true;
        failures++;
        announce('error', { code: err?.code });
        if (err?.code !== 'quota_exceeded' && failures < 8) later(err?.code === 'conflict' ? 300 : Math.min(60_000, 2000 * 2 ** failures));
      } finally { running = null; }
      if (pending && !failures) later(400);
    })();
    return running;
  }
  const later = (ms) => { clearTimeout(timer); timer = setTimeout(flush, ms); };

  db.save = async (force = false) => {
    if (!db.dirty && !force) return;
    db.dirty = false;
    pending = true;
    await keep(db.bytes());
    later(700);
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { db.save(); flush(); } });
  cloud?.watch(async (head) => {
    if (head.rev === rev || running) return;
    if (pending || db.dirty) return later(100); // há algo não salvo aqui: a gravação junta as duas versões
    try {
      const remote = await cloud.pull(head);
      if (pending || db.dirty || remote.rev === rev) return;
      swap(remote.bytes); base = remote.bytes; rev = remote.rev;
      await keep(db.bytes());
      window.dispatchEvent(new CustomEvent('assist:remote'));
      announce('saved');
    } catch { /* a próxima gravação ou abertura tenta de novo */ }
  });
  announce(cloud ? 'saved' : 'local');
  if (pending) later(300);
  return db;
}
