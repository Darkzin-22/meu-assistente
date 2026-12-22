// Resumo do dia: aparece (e é falado) na primeira vez que o app abre em cada dia, neste aparelho.
import { useSyncExternalStore } from 'react';
import { api, todayISO } from './api.js';
import { speak, stopSpeaking, unlockSpeech, voiceReady, claudeVoiceOn, voiceSettings } from './speech.js';

const KEY = 'assist.brief.v1';
let state = null; // { greeting, message, external }
let seen = null; // vale quando o aparelho não deixa salvar
let busy = false;
let disarm = () => {};
const listeners = new Set();
const set = (v) => { state = v; listeners.forEach((fn) => fn()); };

export const useBrief = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => state, () => state);

const last = () => { try { return localStorage.getItem(KEY) || seen; } catch { return seen; } };
const mark = (day) => { seen = day; try { localStorage.setItem(KEY, day); } catch { /* sem armazenamento */ } };
const spoken = () => (state ? [state.greeting, state.message, state.external].filter(Boolean).join('\n') : '');

export async function maybeBrief(user, tz) {
  if (!user || busy || user.settings?.daily_brief === false) return;
  const day = todayISO(tz);
  if (last() === day) return;
  // No dia em que a pessoa começa a usar ainda não há o que resumir.
  const joined = new Date(user.created_at || 0);
  if (new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(joined) === day) { mark(day); return; }
  busy = true;
  try {
    const r = await api.get('/api/briefing', { cache: false });
    if (r._offline || !r.message) return;
    mark(day);
    set(r);
    sayFirst();
  } catch { /* sem resumo desta vez: tenta na próxima abertura */ } finally { busy = false; }
}

async function sayFirst() {
  if (!voiceSettings().enabled) return;
  await voiceReady();
  if (!state) return;
  const retry = (code) => { if (['no_gesture', 'not-allowed'].includes(code)) onFirstTap(); };
  // O navegador só deixa a página falar depois de um toque: se ainda não houve, fala no primeiro.
  if (claudeVoiceOn() || navigator.userActivation?.hasBeenActive) speak(spoken(), { quiet: true, hooks: { onerror: retry } });
  else onFirstTap();
}
function onFirstTap() {
  disarm();
  const on = (e) => {
    if (e.target.closest?.('.dock, .day-brief, .sheet-root')) return;
    disarm();
    sayBrief();
  };
  document.addEventListener('click', on, true);
  disarm = () => { document.removeEventListener('click', on, true); disarm = () => {}; };
}

export function sayBrief() {
  if (!state) return;
  disarm();
  unlockSpeech();
  speak(spoken(), { quiet: true });
}
/** Some da tela. silence=false quando outra resposta já vai falar no lugar. */
export function closeBrief({ silence = true } = {}) {
  if (!state) return;
  disarm();
  if (silence) stopSpeaking();
  set(null);
}
