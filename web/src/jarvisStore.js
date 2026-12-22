// Conversa com o Jarvis compartilhada entre o microfone/campo de texto e o console da tela inicial.
import { useSyncExternalStore } from 'react';

const KEY = 'assist.conversation.v1';
const MAX = 20;
let state = load();
const listeners = new Set();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.history)) return { current: null, history: s.history.slice(-MAX) };
  } catch { /* vazio */ }
  return { current: null, history: [] };
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify({ history: state.history.slice(-MAX) })); } catch { /* sem armazenamento */ }
}
function emit() { listeners.forEach((fn) => fn()); }

export const jarvisStore = {
  get: () => state,
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  /** Inicia uma nova troca (o comando anterior vai para o histórico). */
  start(exchange) {
    const history = state.current && !state.current.loading ? [...state.history, summarize(state.current)].slice(-MAX) : state.history;
    state = { current: { id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`, loading: true, response: null, ...exchange }, history };
    persist();
    emit();
    return state.current.id;
  },
  /** Texto que está chegando da IA (mostrado ao vivo). */
  partial(text) {
    if (!state.current?.loading) return;
    state = { ...state, current: { ...state.current, partial: text } };
    emit();
  },
  status(text) {
    if (!state.current?.loading) return;
    state = { ...state, current: { ...state.current, status: text, partial: '' } };
    emit();
  },
  update(id, patch) {
    if (!state.current || state.current.id !== id) return;
    state = { ...state, current: { ...state.current, ...patch } };
    emit();
  },
  setResult(id, index, result) {
    if (!state.current || state.current.id !== id || !state.current.response) return;
    const results = [...state.current.response.results];
    results[index] = result;
    state = { ...state, current: { ...state.current, response: { ...state.current.response, results } } };
    emit();
  },
  clear() {
    state = { current: null, history: [] };
    persist();
    emit();
  },
};

function summarize(ex) {
  const msg = (ex.response?.results || []).map((r) => r.message).filter(Boolean).join(' ').slice(0, 600);
  return { id: ex.id, transcript: ex.transcript, reply: msg || '', at: Date.now() };
}

if (typeof window !== 'undefined') {
  window.addEventListener('jarvis:partial', (e) => jarvisStore.partial(e.detail));
  window.addEventListener('jarvis:status', (e) => jarvisStore.status(e.detail));
}

export function useJarvis() {
  return useSyncExternalStore(jarvisStore.subscribe, jarvisStore.get, jarvisStore.get);
}
