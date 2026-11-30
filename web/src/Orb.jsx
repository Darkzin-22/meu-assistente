import { useEffect, useRef, useState } from 'react';
import { sampleLevel } from './audioLevel.js';

// Esfera holográfica do Jarvis, na cor do sistema. Gira sozinha e reage à voz:
// ouvindo (mais clara), falando (pulsa com as palavras) e em repouso (respiração lenta).

// Cor da esfera = cor de destaque do sistema (variável --blue do tema).
function themeColors() {
  const hex = getComputedStyle(document.documentElement).getPropertyValue('--blue').trim() || '#00E5FF';
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  const [r, g, b] = m ? [1, 2, 3].map((i) => parseInt(m[i], 16)) : [0, 229, 255];
  const mix = (c, w) => Math.round(c + (255 - c) * w);
  return { main: `${r}, ${g}, ${b}`, hot: `${mix(r, 0.7)}, ${mix(g, 0.7)}, ${mix(b, 0.7)}`, listen: `${mix(r, 0.35)}, ${mix(g, 0.35)}, ${mix(b, 0.35)}` };
}

const N_POINTS = 520;
const N_RINGS = 7;
const N_BARS = 84;
const N_SHARDS = 18;

function fibonacciSphere(n) {
  const pts = [];
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = g * i;
    pts.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, ph: Math.random() * Math.PI * 2, sp: 0.6 + Math.random() * 1.8 });
  }
  return pts;
}

function makeRings() {
  return Array.from({ length: N_RINGS }, (_, i) => {
    const gaps = Array.from({ length: 72 }, () => Math.random() < 0.28);
    return { tiltX: (Math.random() - 0.5) * Math.PI, tiltZ: (Math.random() - 0.5) * Math.PI, speed: (0.15 + Math.random() * 0.5) * (i % 2 ? 1 : -1), scale: 0.86 + Math.random() * 0.34, gaps, width: 0.6 + Math.random() * 1.4 };
  });
}

function makeShards() {
  return Array.from({ length: N_SHARDS }, () => ({ a: Math.random() * Math.PI * 2, r: 1.05 + Math.random() * 0.45, tilt: (Math.random() - 0.5) * 1.2, speed: (0.2 + Math.random() * 0.6) * (Math.random() < 0.5 ? -1 : 1), w: 4 + Math.random() * 10, h: 2 + Math.random() * 4 }));
}

export default function Orb({ size = 300 }) {
  const ref = useRef(null);
  const [mode, setMode] = useState('idle');
  const modeRef = useRef('idle');

  useEffect(() => {
    const onListen = (e) => { modeRef.current = e.detail ? 'listening' : modeRef.current === 'listening' ? 'idle' : modeRef.current; setMode(modeRef.current); };
    const onSpeak = (e) => { modeRef.current = e.detail ? 'speaking' : 'idle'; setMode(modeRef.current); };
    const onThink = (e) => { if (modeRef.current !== 'speaking') { modeRef.current = e.detail ? 'thinking' : 'idle'; setMode(modeRef.current); } };
    window.addEventListener('jarvis:listening', onListen);
    window.addEventListener('jarvis:speaking', onSpeak);
    window.addEventListener('jarvis:thinking', onThink);
    return () => {
      window.removeEventListener('jarvis:listening', onListen);
      window.removeEventListener('jarvis:speaking', onSpeak);
      window.removeEventListener('jarvis:thinking', onThink);
    };
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const pts = fibonacciSphere(N_POINTS);
    const rings = makeRings();
    const shards = makeShards();
    const bars = Array.from({ length: N_BARS }, () => ({ ph: Math.random() * 6.28, sp: 4 + Math.random() * 7 }));
    let raf = 0;
    let last = performance.now();
    let rotY = 0, rotRing = 0, energy = 0;
    let themeKey = null;
    let colors = themeColors();

    const draw = (nowMs) => {
      const dt = Math.min(0.05, (nowMs - last) / 1000);
      last = nowMs;
      const t = nowMs / 1000;
      const m = modeRef.current;
      let lv = sampleLevel(dt);
      if (m === 'speaking') lv = Math.max(lv, 0.32 + 0.28 * Math.abs(Math.sin(t * 8.3) * Math.sin(t * 3.1 + 1)));
      if (m === 'thinking') lv = Math.max(lv, 0.12 + 0.08 * Math.sin(t * 5));
      if (m === 'listening') lv = Math.max(lv, 0.06);
      energy += (lv - energy) * Math.min(1, dt * 10);
      const e = reduce ? energy * 0.4 : energy;

      const light = document.documentElement.dataset.theme === 'light';
      if (themeKey !== document.documentElement.dataset.theme) { themeKey = document.documentElement.dataset.theme; colors = themeColors(); }
      const W = canvas.width, H = canvas.height;
      const cx = W / 2, cy = H / 2;
      const R = W * 0.27 * (1 + e * 0.1 + 0.015 * Math.sin(t * 1.3));
      const F = 3.2; // perspectiva
      // Cores: dourado; ao ouvir, puxa para âmbar-avermelhado
      const gold = m === 'listening' ? colors.listen : colors.main;
      const hot = colors.hot;

      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';

      // Núcleo luminoso
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (1.05 + e * 0.6));
      core.addColorStop(0, `rgba(${hot}, ${0.55 + e * 0.4})`);
      core.addColorStop(0.25, `rgba(${gold}, ${0.28 + e * 0.3})`);
      core.addColorStop(0.7, `rgba(${gold}, ${0.07 + e * 0.08})`);
      core.addColorStop(1, `rgba(${gold}, 0)`);
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.7, 0, Math.PI * 2);
      ctx.fill();

      // Varredura de radar
      if (typeof ctx.createConicGradient === 'function') {
        const sweep = ctx.createConicGradient(t * (1.1 + e * 2), cx, cy);
        sweep.addColorStop(0, `rgba(${gold}, ${0.16 + e * 0.22})`);
        sweep.addColorStop(0.09, `rgba(${gold}, 0)`);
        sweep.addColorStop(1, `rgba(${gold}, 0)`);
        ctx.fillStyle = sweep;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.62, 0, Math.PI * 2);
        ctx.fill();
      }

      // Partículas na superfície da esfera (girando em 3D)
      rotY += dt * (reduce ? 0.08 : 0.22 + e * 1.6);
      const tiltX = 0.38 + Math.sin(t * 0.17) * 0.12;
      const cyR = Math.cos(rotY), syR = Math.sin(rotY), cxT = Math.cos(tiltX), sxT = Math.sin(tiltX);
      for (const p of pts) {
        const x1 = p.x * cyR + p.z * syR;
        const z1 = -p.x * syR + p.z * cyR;
        const y2 = p.y * cxT - z1 * sxT;
        const z2 = p.y * sxT + z1 * cxT;
        const wob = 1 + e * 0.22 * (0.5 + 0.5 * Math.sin(t * p.sp * 3 + p.ph));
        const s = F / (F - z2);
        const x = cx + x1 * R * wob * s;
        const y = cy + y2 * R * wob * s;
        const depth = (z2 + 1) / 2;
        const a = 0.12 + depth * 0.75 * (0.6 + 0.4 * Math.sin(t * p.sp + p.ph));
        const sz = (0.6 + depth * 1.6) * dpr * (1 + e * 0.8);
        ctx.fillStyle = `rgba(${depth > 0.8 ? hot : gold}, ${Math.min(1, a)})`;
        ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }

      // Anéis 3D segmentados (efeito de holograma/circuito)
      rotRing += dt * (reduce ? 0.1 : 0.35 + e * 2.2);
      ctx.lineCap = 'round';
      for (const ring of rings) {
        const rr = R * ring.scale * (1 + e * 0.12);
        const a0 = rotRing * ring.speed;
        const ctX = Math.cos(ring.tiltX), stX = Math.sin(ring.tiltX), ctZ = Math.cos(ring.tiltZ), stZ = Math.sin(ring.tiltZ);
        const segs = ring.gaps.length;
        let prev = null;
        for (let k = 0; k <= segs; k++) {
          const th = a0 + (k / segs) * Math.PI * 2;
          let x = Math.cos(th), y = 0, z = Math.sin(th);
          // inclinações
          let y1 = y * ctX - z * stX; let z1 = y * stX + z * ctX;
          let x2 = x * ctZ - y1 * stZ; let y2 = x * stZ + y1 * ctZ;
          const s = F / (F - z1);
          const px = cx + x2 * rr * s, py = cy + y2 * rr * s;
          if (prev && !ring.gaps[k % segs]) {
            const depth = (z1 + 1) / 2;
            ctx.strokeStyle = `rgba(${gold}, ${0.1 + depth * 0.55 + e * 0.25})`;
            ctx.lineWidth = ring.width * dpr * (0.7 + depth * 0.8);
            ctx.beginPath();
            ctx.moveTo(prev[0], prev[1]);
            ctx.lineTo(px, py);
            ctx.stroke();
          }
          prev = [px, py];
        }
      }

      // Anéis externos planos com marcações
      for (let i = 0; i < 3; i++) {
        const rr = R * (1.32 + i * 0.13) * (1 + e * 0.05);
        const rot = t * (0.15 + i * 0.08) * (i % 2 ? -1 : 1) * (1 + e * 3);
        ctx.strokeStyle = `rgba(${gold}, ${0.22 + e * 0.3 - i * 0.04})`;
        ctx.lineWidth = (i === 1 ? 2.2 : 1) * dpr;
        for (let j = 0; j < 4; j++) {
          ctx.beginPath();
          ctx.arc(cx, cy, rr, rot + j * (Math.PI / 2), rot + j * (Math.PI / 2) + Math.PI / (2.6 + i));
          ctx.stroke();
        }
      }
      ctx.strokeStyle = `rgba(${gold}, ${0.25 + e * 0.3})`;
      ctx.lineWidth = 1 * dpr;
      for (let i = 0; i < 120; i++) {
        const a = (i / 120) * Math.PI * 2 - t * 0.05;
        const r1 = R * 1.78, r2 = R * (i % 10 === 0 ? 1.86 : 1.81);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        ctx.stroke();
      }

      // Rótulos de graus girando + colchetes de mira nos cantos
      ctx.fillStyle = `rgba(${gold}, ${0.45 + e * 0.3})`;
      ctx.font = `${Math.round(8.5 * dpr)}px Orbitron, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < 4; i++) {
        const a = i * (Math.PI / 2) - t * 0.05;
        ctx.fillText(String(i * 90).padStart(3, '0'), cx + Math.cos(a) * R * 1.68, cy + Math.sin(a) * R * 1.68);
      }
      const bl = W * 0.07, pad = W * 0.02;
      ctx.strokeStyle = `rgba(${gold}, ${0.5 + e * 0.4})`;
      ctx.lineWidth = 1.5 * dpr;
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const x0 = sx > 0 ? pad : W - pad, y0 = sy > 0 ? pad : H - pad;
        ctx.beginPath();
        ctx.moveTo(x0, y0 + sy * bl); ctx.lineTo(x0, y0); ctx.lineTo(x0 + sx * bl, y0);
        ctx.stroke();
      }

      // Barras de voz ao redor (crescem com a energia)
      if (e > 0.03) {
        ctx.lineWidth = 2 * dpr;
        for (let i = 0; i < N_BARS; i++) {
          const b = bars[i];
          const a = (i / N_BARS) * Math.PI * 2 + t * 0.2;
          const len = R * (0.05 + e * 0.42 * (0.35 + 0.65 * Math.abs(Math.sin(t * b.sp + b.ph))));
          const r1 = R * 1.16;
          ctx.strokeStyle = `rgba(${hot}, ${0.25 + e * 0.6})`;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
          ctx.lineTo(cx + Math.cos(a) * (r1 + len), cy + Math.sin(a) * (r1 + len));
          ctx.stroke();
        }
      }

      // Fragmentos retangulares orbitando (painéis de dados)
      for (const sh of shards) {
        sh.a += dt * sh.speed * (1 + e * 3);
        const x = Math.cos(sh.a) * sh.r, z = Math.sin(sh.a) * sh.r;
        const y = z * Math.sin(sh.tilt);
        const zz = z * Math.cos(sh.tilt);
        const s = F / (F - zz);
        const px = cx + x * R * s, py = cy + y * R * s;
        const depth = (zz / sh.r + 1) / 2;
        ctx.strokeStyle = `rgba(${gold}, ${0.15 + depth * 0.5})`;
        ctx.lineWidth = 1 * dpr;
        ctx.strokeRect(px - (sh.w * dpr) / 2, py - (sh.h * dpr) / 2, sh.w * dpr * s, sh.h * dpr * s);
      }

      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return (
    <div className={`orb orb-${mode}`} style={{ width: size, height: size }}>
      <canvas ref={ref} style={{ width: size, height: size }} aria-label="Jarvis" role="img" />
    </div>
  );
}
