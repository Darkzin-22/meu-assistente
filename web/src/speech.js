// Voz do Jarvis: dentro do Claude usa a voz do Claude; nas outras versões, a síntese de voz do próprio aparelho.
import { bumpLevel } from './audioLevel.js';
import { IN_CLAUDE, use, within, known, giveUp } from './claude/bridge.js';
// As preferências ficam salvas neste aparelho, porque as vozes disponíveis variam entre iPhone e computador.

const KEY = 'assist.voice.v1';
const MALE_HINTS = ['felipe', 'daniel', 'ricardo', 'antonio', 'antônio', 'fabio', 'fábio', 'thiago', 'diego', 'humberto', 'donato', 'julio', 'júlio', 'nicolau', 'valerio', 'valério', 'male', 'masculin'];

export function voiceSettings() {
  try {
    return { enabled: true, voiceURI: '', claudeVoice: '', rate: 1.0, pitch: 0.85, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { enabled: true, voiceURI: '', claudeVoice: '', rate: 1.0, pitch: 0.85 };
  }
}
export function saveVoiceSettings(v) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...voiceSettings(), ...v })); } catch { /* sem armazenamento */ }
}

const deviceVoice = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
/** Voz do Claude disponível agora? */
export const claudeVoiceOn = () => Boolean(IN_CLAUDE && known('tts'));
/** Espera a voz do Claude responder se existe (no máximo alguns segundos). */
export const voiceReady = () => (IN_CLAUDE ? within('tts', 4000) : Promise.resolve());
export const ttsSupported = () => !muted && (claudeVoiceOn() || deviceVoice());
let muted = false; // o usuário desligou a leitura em voz alta nas permissões do Claude: não falar de outro jeito

/** Vozes em português (as do Brasil primeiro). */
export function portugueseVoices() {
  if (!deviceVoice()) return [];
  return speechSynthesis.getVoices()
    .filter((v) => /^pt/i.test(v.lang))
    .sort((a, b) => (b.lang === 'pt-BR') - (a.lang === 'pt-BR') || a.name.localeCompare(b.name));
}

export function onVoicesReady(fn) {
  if (!deviceVoice()) return () => {};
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
    .replace(/\s*\(([^)]*)\)/g, ', $1')
    // "R$ 1.234,50" → "1234 reais e 50 centavos" (algumas vozes leem "R$" letra por letra)
    .replace(/(-)?R\$\s?(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})/g, (_, neg, int, cents) => {
      const n = Number(int.replace(/\./g, ''));
      const c = Number(cents);
      const reais = n === 1 ? '1 real' : `${n} reais`;
      return `${neg ? 'menos ' : ''}${n || !c ? reais : ''}${n && c ? ' e ' : ''}${c ? `${c} centavo${c > 1 ? 's' : ''}` : ''}`;
    });
}

let unlocked = false;
/**
 * O iPhone só libera a voz depois de um toque do usuário: chame isto DENTRO de um toque
 * (e não cancele logo em seguida, senão o destrave pode não valer).
 */
// Áudio silencioso de 0,1 s: tocá-lo num toque "acorda" o áudio do iPhone para mídia.
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let silentEl = null;
export function unlockSpeech() {
  if (claudeVoiceOn()) return; // a voz do Claude só precisa de um toque na página
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    silentEl ||= Object.assign(new Audio(SILENT_WAV), { playsInline: true });
    silentEl.play().catch(() => {});
  } catch { /* ignore */ }
  if (unlocked || !deviceVoice()) return;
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

// ---------------------------------------------------------------- Voz do Claude
export const CLAUDE_VOICES = [['', 'Automática'], ['buttery', 'Aveludada'], ['rounded', 'Encorpada'], ['airy', 'Leve'], ['glassy', 'Cristalina']];
let soundButton = null; // { drawn, on } quando a plataforma controla o som (iPhone, Safari, Firefox)
const failed = (reason) => window.dispatchEvent(new CustomEvent('jarvis:speech-failed', { detail: reason }));

if (IN_CLAUDE) {
  use('tts').then((t) => {
    t?.onState?.(({ state }) => setSpeaking(state === 'speaking'));
    t?.onPosition?.(() => bumpLevel(0.55 + Math.random() * 0.4));
    t?.onSound?.((s) => { soundButton = s; });
  });
}
/** No iPhone (e no Safari/Firefox), a plataforma desenha o próprio botão de som neste lugar. */
export async function attachSoundButton(el, tone) {
  const t = await use('tts');
  try { return Boolean(await t?.soundButton?.(el, { tone })); } catch { return false; }
}

async function speakClaude(t, text, s, hooks, quiet) {
  const lines = chunks(text, 1200).slice(0, 12).map((x) => ({ text: x, language: 'pt-BR', ...(s.claudeVoice ? { voice: s.claudeVoice } : {}) }));
  try {
    hooks.onstart?.('voz do Claude');
    await t.speak(lines, { rate: Number(s.rate) || 1, language: 'pt-BR' });
    hooks.onend?.();
  } catch (err) {
    const code = err?.code || 'upstream_error';
    setSpeaking(false);
    if (code === 'not_granted') { muted = true; giveUp('tts'); }
    if (code !== 'stopped') { hooks.onerror?.(code); if (!quiet) failed(code); } else if (soundButton?.drawn && !soundButton.on && !quiet) failed('sound_off');
  }
}

let speakSeq = 0;
let watchdog = 0;
const setSpeaking = (v) => window.dispatchEvent(new CustomEvent('jarvis:speaking', { detail: v }));

/**
 * Fala uma mensagem. hooks (opcional) recebe onstart/onend/onerror. quiet: se não der para falar, não avisa na tela.
 */
export function speak(message, { force = false, quiet = false, hooks = {} } = {}) {
  const s = voiceSettings();
  if (!ttsSupported() || (!s.enabled && !force)) return;
  const text = speechText(message);
  if (!text) return;
  if (claudeVoiceOn()) { speakClaude(known('tts'), text, s, hooks, quiet); return; }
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
      // Se a fala não começar, avisa (ex.: iPhone no modo silencioso ou voz bloqueada).
      let started = false;
      setTimeout(() => { if (!started && seq === speakSeq && !quiet) failed('device'); }, 3000);
      window.addEventListener('jarvis:speaking', function onS(e) { if (e.detail) { started = true; window.removeEventListener('jarvis:speaking', onS); } });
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
  if (claudeVoiceOn()) { known('tts').stop().catch(() => {}); setSpeaking(false); return; }
  if (!deviceVoice()) return;
  speakSeq++;
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  clearTimeout(watchdog);
  setSpeaking(false);
}
