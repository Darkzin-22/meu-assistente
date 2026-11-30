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
/**
 * O iPhone só libera a voz depois de um toque do usuário: chame isto DENTRO de um toque
 * (e não cancele logo em seguida, senão o destrave pode não valer).
 */
export function unlockSpeech() {
  if (unlocked || !ttsSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance('.');
    u.volume = 0;
    u.rate = 2;
    speechSynthesis.speak(u);
    unlocked = true;
  } catch { /* ignore */ }
}

/** Pede ao aparelho para tocar áudio pelo alto-falante (depois de usar o microfone, o iPhone pode deixar a voz no fone de ligação). */
export function setPlaybackMode() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* sem suporte */ }
}
export function setRecordMode() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch { /* sem suporte */ }
}

/** Divide em frases curtas (vozes longas às vezes são cortadas no meio pelo navegador). */
function chunks(text, max = 200) {
  const parts = text.match(/[^.!?]+[.!?]*/g) || [text];
  const out = [];
  let cur = '';
  for (const p of parts.map((x) => x.trim()).filter(Boolean)) {
    if ((cur + ' ' + p).trim().length > max && cur) { out.push(cur); cur = p; } else cur = (cur + ' ' + p).trim();
  }
  if (cur) out.push(cur);
  return out;
}

let speakSeq = 0;
let watchdog = 0;
const setSpeaking = (v) => window.dispatchEvent(new CustomEvent('jarvis:speaking', { detail: v }));

/**
 * Fala uma mensagem. hooks (opcional) recebe onstart/onend/onerror — usado no diagnóstico.
 */
export function speak(message, { force = false, hooks = {} } = {}) {
  const s = voiceSettings();
  if (!ttsSupported() || (!s.enabled && !force)) return;
  const text = speechText(message);
  if (!text) return;
  const seq = ++speakSeq;
  const run = () => {
    if (seq !== speakSeq) return; // uma fala mais nova já foi pedida
    try {
      setPlaybackMode();
      const v = pickVoice(s);
      const parts = chunks(text);
      parts.forEach((part, i) => {
        const u = new SpeechSynthesisUtterance(part);
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'pt-BR';
        u.rate = Number(s.rate) || 1;
        u.pitch = Number(s.pitch) || 0.85;
        u.volume = 1;
        if (i === 0) u.onstart = () => { setSpeaking(true); hooks.onstart?.(v?.name || 'voz padrão'); };
        u.onboundary = () => bumpLevel(0.75 + Math.random() * 0.25); // a esfera pulsa a cada palavra
        if (i === parts.length - 1) u.onend = () => { clearTimeout(watchdog); setSpeaking(false); hooks.onend?.(); };
        u.onerror = (e) => { clearTimeout(watchdog); setSpeaking(false); if (e.error !== 'interrupted' && e.error !== 'canceled') hooks.onerror?.(e.error); };
        speechSynthesis.speak(u);
      });
      // Alguns navegadores não avisam o fim da fala: destrava a animação depois de um tempo estimado.
      clearTimeout(watchdog);
      watchdog = setTimeout(() => setSpeaking(false), 1500 + text.length * 90);
      // Safari às vezes fica "pausado" depois de cancelar.
      if (speechSynthesis.paused) speechSynthesis.resume();
    } catch (err) { hooks.onerror?.(String(err?.message || err)); }
  };
  // Cancelar e falar no mesmo instante faz o Safari descartar a nova fala: espera um pouco depois de cancelar.
  if (speechSynthesis.speaking || speechSynthesis.pending) {
    speechSynthesis.cancel();
    setTimeout(run, 150);
  } else {
    run();
  }
}

export function stopSpeaking() {
  if (!ttsSupported()) return;
  speakSeq++;
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  clearTimeout(watchdog);
  setSpeaking(false);
}
