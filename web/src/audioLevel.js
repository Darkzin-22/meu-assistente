// Nível de "energia" da voz (0 a 1) que movimenta a esfera do Jarvis.
// Fontes: microfone real (Web Audio), palavras reconhecidas e palavras faladas pelo Jarvis.

let target = 0;
let level = 0;
let meter = null; // { ctx, raf, stream, own }

/** Pulso momentâneo (ex.: uma palavra reconhecida ou falada). */
export function bumpLevel(v = 0.7) {
  target = Math.max(target, Math.min(1, v));
}

/** Avança o nível suavemente; chamado a cada quadro da animação. */
export function sampleLevel(dt) {
  level += (target - level) * Math.min(1, dt * 14);
  target *= Math.pow(0.04, dt); // decai rápido quando não há som
  return level;
}

/** Mede o volume real de um fluxo de áudio (microfone). */
export function startMeter(stream, { own = false } = {}) {
  stopMeter();
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.6;
    src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const m = { ctx, stream, own, raf: 0 };
    const loop = () => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; sum += x * x; }
      const rms = Math.sqrt(sum / buf.length);
      target = Math.max(target * 0.85, Math.min(1, rms * 5));
      m.raf = requestAnimationFrame(loop);
    };
    loop();
    meter = m;
  } catch { /* sem Web Audio */ }
}

/** Abre o microfone só para medir o volume (usado junto com o reconhecimento de voz do aparelho). */
export async function startOwnMicMeter() {
  if (!navigator.mediaDevices?.getUserMedia) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    startMeter(stream, { own: true });
  } catch { /* sem permissão: a esfera usa os pulsos das palavras */ }
}

export function stopMeter() {
  if (!meter) return;
  cancelAnimationFrame(meter.raf);
  try { meter.ctx.close(); } catch { /* ignore */ }
  if (meter.own) meter.stream.getTracks().forEach((t) => t.stop());
  meter = null;
}

/** No iPhone/iPad o Safari não permite medir o microfone enquanto o reconhecimento de voz está ativo. */
export const isAppleMobile = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
