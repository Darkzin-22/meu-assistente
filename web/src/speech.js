// Voz do Jarvis: síntese de voz do próprio aparelho (gratuita, funciona offline).
import { bumpLevel } from './audioLevel.js';
// As preferências ficam salvas neste aparelho, porque as vozes disponíveis variam entre iPhone e computador.

const KEY = 'assist.voice.v1';
const MALE_HINTS = ['felipe', 'daniel', 'ricardo', 'antonio', 'antônio', 'fabio', 'fábio', 'thiago', 'diego', 'humberto', 'donato', 'julio', 'júlio', 'nicolau', 'valerio', 'valério', 'male', 'masculin'];

export function voiceSettings() {
  try {
    return { enabled: true, voiceURI: '', rate: 1.0, pitch: 0.85, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { enabled: true, voiceURI: '', rate: 1.0, pitch: 0.85 };
  }
}
export function saveVoiceSettings(v) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...voiceSettings(), ...v })); } catch { /* sem armazenamento */ }
}

export const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Vozes em português (as do Brasil primeiro). */
export function portugueseVoices() {
  if (!ttsSupported()) return [];
  return speechSynthesis.getVoices()
    .filter((v) => /^pt/i.test(v.lang))
    .sort((a, b) => (b.lang === 'pt-BR') - (a.lang === 'pt-BR') || a.name.localeCompare(b.name));
}

export function onVoicesReady(fn) {
  if (!ttsSupported()) return () => {};
  fn();
  speechSynthesis.addEventListener?.('voiceschanged', fn);
  return () => speechSynthesis.removeEventListener?.('voiceschanged', fn);
}

function pickVoice(settings) {
  const voices = portugueseVoices();
  if (settings.voiceURI) {
    const v = voices.find((x) => x.voiceURI === settings.voiceURI);
    if (v) return v;
  }
  // Padrão: voz masculina do Brasil, se houver (mais próxima de um "mordomo").
  return voices.find((v) => v.lang === 'pt-BR' && MALE_HINTS.some((h) => v.name.toLowerCase().includes(h)))
    || voices.find((v) => v.lang === 'pt-BR')
    || voices[0]
    || null;
}

/** Deixa o texto bom para ser falado. */
export function speechText(message) {
  return String(message || '')
    .split('\n')
    .map((l) => l.replace(/^•\s*/, '').trim())
    .filter(Boolean)
    .map((l) => (/[.!?:]$/.test(l) ? l : `${l}.`))
    .join(' ')
    .replace(/\s—\s/g, ', ')
    .replace(/\s*\(([^)]*)\)/g, ', $1');
}

let unlocked = false;
/** O iPhone só libera a voz depois de um toque do usuário: chame isto dentro de um toque. */
export function unlockSpeech() {
  if (unlocked || !ttsSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
    unlocked = true;
  } catch { /* ignore */ }
}

export function speak(message, { force = false } = {}) {
  const s = voiceSettings();
  if (!ttsSupported() || (!s.enabled && !force)) return;
  const text = speechText(message);
  if (!text) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(s);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'pt-BR';
    u.rate = Number(s.rate) || 1;
    u.pitch = Number(s.pitch) || 0.85;
    window.dispatchEvent(new CustomEvent('jarvis:speaking', { detail: true }));
    u.onend = u.onerror = () => window.dispatchEvent(new CustomEvent('jarvis:speaking', { detail: false }));
    u.onboundary = () => bumpLevel(0.75 + Math.random() * 0.25); // a esfera pulsa a cada palavra
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

export function stopSpeaking() {
  if (ttsSupported()) speechSynthesis.cancel();
}
