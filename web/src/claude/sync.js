// Sincronização entre celular e computador na versão dentro do Claude.
// O banco SQLite é dividido em pedaços identificados pelo conteúdo e guardado na área PRIVADA do usuário
// (data/users/<id>/), que nem o dono da página consegue ler de outra pessoa. Só os pedaços que mudaram são enviados.
import { use, within, known } from './bridge.js';

const CHUNK = 128 * 1024;
const LEASE = 8000;
const device = (() => {
  try {
    const k = 'assist.device';
    const v = localStorage.getItem(k) || crypto.randomUUID();
    localStorage.setItem(k, v);
    return v;
  } catch { return crypto.randomUUID(); }
})();

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const announce = (state, detail = {}) => window.dispatchEvent(new CustomEvent('assist:sync', { detail: { state, ...detail } }));

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
async function pack(bytes) {
  if (typeof CompressionStream === 'function') return { z: 1, d: toB64(await pipe(bytes, new CompressionStream('gzip'))) };
  return { z: 0, d: toB64(bytes) };
}
async function unpack({ z, d }) {
  const bytes = fromB64(String(d || ''));
  if (!z) return bytes;
  if (typeof DecompressionStream !== 'function') throw new Error('Atualize o navegador para abrir os dados sincronizados.');
  return pipe(bytes, new DecompressionStream('gzip'));
}
async function hash(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(h.subarray(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
}
async function split(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const part = bytes.subarray(i, i + CHUNK);
    out.push({ id: await hash(part), part });
  }
  return out;
}

/** Tenta mais uma vez quando a falha é passageira. */
async function steady(fn) {
  try { return await fn(); } catch (err) {
    if (err?.code !== 'unavailable') throw err;
    await wait(400 + Math.random() * 800);
    return fn();
  }
}

export class Cloud {
  constructor(db, uid) {
    this.col = db.collection(`data/users/${uid}`);
    this.meta = this.col.doc('principal');
    this.cache = new Map(); // pedaços da última versão conhecida
    this.chunks = [];
  }

  /** null = este acesso não tem armazenamento (funciona só neste aparelho). Lança erro se ainda não respondeu. */
  static async connect() {
    const db = known('db') ?? (await within('db', 20_000));
    if (!db) {
      if (known('db') === null) return null;
      throw new Error('Seus dados ainda não responderam.');
    }
    const user = await within('user', 20_000);
    let uid = null;
    try { uid = await user?.id(); } catch { uid = null; }
    return uid ? new Cloud(db, uid) : null;
  }

  async head() {
    const snap = await steady(() => this.meta.get());
    if (snap.metadata?.fromCache) throw Object.assign(new Error('Sem resposta do armazenamento.'), { code: 'unavailable' });
    return read(snap);
  }

  /** Baixa a versão descrita por head (só os pedaços que ainda não temos). */
  async pull(head) {
    for (let attempt = 0; ; attempt++) {
      const parts = await Promise.all(head.chunks.map(async (id) => {
        if (this.cache.has(id)) return this.cache.get(id);
        const s = await steady(() => this.col.doc(`p-${id}`).get());
        return s.exists ? unpack(s.data()) : null;
      }));
      if (parts.every(Boolean)) {
        this.remember(head.chunks.map((id, i) => ({ id, part: parts[i] })));
        const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
        let at = 0;
        for (const p of parts) { bytes.set(p, at); at += p.length; }
        return { bytes, rev: head.rev };
      }
      // Outro aparelho gravou no meio da leitura: relê o índice e tenta de novo.
      if (attempt >= 4) throw new Error('Não consegui baixar seus dados por completo.');
      await wait(700);
      head = (await this.head()) || head;
    }
  }

  remember(list) {
    this.cache = new Map(list.map((c) => [c.id, c.part.slice()]));
    this.chunks = list.map((c) => c.id);
  }

  /** Reserva a gravação para um aparelho por vez. */
  async lock() {
    for (let i = 0; i < 10; i++) {
      const r = await steady(() => this.meta.acquire({ holder: device, ttlMs: LEASE }));
      if (r.acquired) return;
      const left = Date.parse(r.expiresAt || '') - Date.now();
      await wait(Math.max(250, Math.min(Number.isFinite(left) ? left + 50 : 900, 1500)) + Math.random() * 250);
    }
  }

  /** Envia o banco. expect = versão em que ele se baseia: se outro aparelho gravou depois dela, não sobrescreve. */
  async push(bytes, expect) {
    const before = this.chunks;
    const list = await split(bytes);
    for (const c of list) {
      if (this.cache.has(c.id)) continue;
      const body = await pack(c.part);
      await steady(() => this.col.doc(`p-${c.id}`).set(body));
    }
    // O envio pode ter demorado mais que a reserva: renova e confere antes de trocar o índice.
    await this.lock();
    if (((await this.head())?.rev || null) !== expect) throw Object.assign(new Error('Outro aparelho gravou antes.'), { code: 'conflict' });
    const rev = crypto.randomUUID();
    await steady(() => this.meta.set({ rev, chunks: list.map((c) => c.id), size: bytes.length, by: device, at: new Date().toISOString() }));
    this.meta.acquire({ holder: device, ttlMs: 1000 }).catch(() => {}); // passa a vez logo
    const now = new Set(list.map((c) => c.id));
    this.remember(list);
    for (const id of before) if (!now.has(id)) this.col.doc(`p-${id}`).delete().catch(() => {});
    return rev;
  }

  /** Avisa quando outro aparelho gravar. */
  watch(onChange) {
    return this.meta.onSnapshot((snap) => {
      if (snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) return;
      const h = read(snap);
      if (h && h.by !== device) onChange(h);
    }, () => announce('off'));
  }
}

function read(snap) {
  const d = snap.exists ? snap.data() : null;
  return d?.rev && Array.isArray(d.chunks) ? { rev: String(d.rev), chunks: d.chunks.map(String), by: d.by } : null;
}

export { announce };
use('db'); use('user');
