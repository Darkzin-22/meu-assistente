// Ponte com o Claude: só existe na versão que abre dentro do claude.ai (VITE_ARTIFACT=1).
// Cada recurso (IA, voz, dados, ditado, arquivos) pode não estar disponível; o app funciona sem ele.
export const IN_CLAUDE = import.meta.env?.VITE_ARTIFACT === '1';

const asked = new Map();
const state = {}; // nome → undefined (perguntando) | objeto | null (indisponível)

const announce = () => window.dispatchEvent(new CustomEvent('claude:caps'));

async function runtime() {
  for (let i = 0; i < 40 && !window.claude?.use; i++) await new Promise((r) => setTimeout(r, 75));
  return window.claude?.use ? window.claude : null;
}

/** Recurso do Claude, ou null se esta visualização não oferece. A resposta fica guardada. */
export function use(name) {
  if (!IN_CLAUDE) return Promise.resolve(null);
  if (!asked.has(name)) {
    asked.set(name, (async () => {
      let ns = null;
      try { ns = (await (await runtime())?.use(name)) ?? null; } catch { ns = null; }
      if (state[name] !== null) state[name] = ns;
      announce();
      return ns;
    })());
  }
  return asked.get(name);
}

/** Igual a use(), mas desiste depois de um tempo (o recurso ainda pode aparecer depois). */
export function within(name, ms) {
  return Promise.race([use(name), new Promise((r) => setTimeout(() => r(null), ms))]);
}

/** O que já se sabe agora, sem esperar: undefined = ainda perguntando. */
export const known = (name) => state[name];

/** O usuário (ou a plataforma) recusou este recurso: não insistir nesta visita. */
export function giveUp(name) { state[name] = null; announce(); }

/** O que estava na tela quando saiu uma versão nova da página: a aba e o texto ainda não enviado. */
export const kept = {};
export function boot(start) {
  const hot = IN_CLAUDE ? window.claude?.hot : null;
  const go = (data) => { if (data && typeof data === 'object') Object.assign(kept, data); start(); };
  try { hot?.snapshot?.(() => ({ tab: kept.tab, draft: kept.draft })); } catch { /* sem suporte */ }
  if (hot?.ready) hot.ready(go); else go(hot?.data);
}

/** Última situação da sincronização (a tela pode abrir depois do aviso). */
export const sync = { state: null };
if (IN_CLAUDE) window.addEventListener('assist:sync', (e) => { sync.state = e.detail.state; });

if (IN_CLAUDE) for (const n of ['sample', 'tts', 'dictation', 'downloads', 'mcp']) use(n);
