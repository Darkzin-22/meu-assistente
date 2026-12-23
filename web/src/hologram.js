// O Jarvis em 3D (WebGL): esfera de circuitos com luz correndo, núcleo, órbitas e o anel de voz.
// Tudo é desenhado com pontos, linhas e poucos triângulos, para ficar leve no celular.
import { sampleLevel } from './audioLevel.js';

const TAU = Math.PI * 2;
const ease = (from, to, k) => from + (to - from) * Math.min(1, k);

// Sempre a mesma sequência: o Jarvis tem um "rosto" fixo, igual em todos os aparelhos.
function random(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

// ---------------------------------------------------------------- Formas (x, y, z, semente, fase, brilho, tamanho)
const sph = (lat, lon, r = 1) => [Math.cos(lat) * Math.cos(lon) * r, Math.sin(lat) * r, Math.cos(lat) * Math.sin(lon) * r];

/** Trilhas de circuito sobre a esfera: andam em linha reta e viram em ângulo reto. */
function circuits(rand, tracks) {
  const lines = [], nodes = [];
  const step = Math.PI / 26;
  for (let n = 0; n < tracks; n++) {
    let lat = Math.round((Math.asin(rand() * 1.9 - 0.95)) / step) * step;
    let lon = Math.round((rand() * TAU) / step) * step;
    const seed = rand(), glow = 0.3 + rand() * 0.7;
    const path = [[lat, lon]];
    let across = rand() < 0.65;
    for (let leg = 2 + Math.floor(rand() * 4); leg > 0; leg--) {
      const dir = rand() < 0.5 ? -1 : 1;
      // Perto dos polos os meridianos se juntam: passos maiores mantêm o mesmo comprimento.
      const wide = Math.min(4, 1 / Math.max(0.25, Math.cos(lat)));
      for (let k = (across ? 3 : 1) + Math.floor(rand() * (across ? 9 : 4)); k > 0; k--) {
        if (across) lon += (dir * step * wide) / 2; else lat = Math.max(-1.45, Math.min(1.45, lat + (dir * step) / 2));
        path.push([lat, lon]);
      }
      across = !across;
    }
    for (let i = 1; i < path.length; i++) {
      lines.push(...sph(...path[i - 1]), seed, (i - 1) / path.length, glow, 0, ...sph(...path[i]), seed, i / path.length, glow, 0);
    }
    for (const end of [path[0], path[path.length - 1]]) nodes.push(...sph(...end), seed, end === path[0] ? 0 : 1, 0.95, 3 + rand() * 2.2);
  }
  return { lines, nodes };
}

function dots(rand, n) {
  const out = [], turn = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y);
    out.push(Math.cos(turn * i) * r, y, Math.sin(turn * i) * r, rand(), rand(), 0.34, 1.5);
  }
  return out;
}

/** Rede de "neurônios" dentro da esfera. */
function network(rand, n) {
  const pts = [], turn = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), k = 0.52 + rand() * 0.2;
    pts.push([Math.cos(turn * i) * r * k, y * k, Math.sin(turn * i) * r * k]);
  }
  const lines = [], nodes = [], seen = new Set();
  pts.forEach((p, i) => {
    nodes.push(...p, rand(), rand(), 0.85, 2.6);
    pts.map((q, j) => [Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), j]).sort((a, b) => a[0] - b[0]).slice(1, 4).forEach(([, j]) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (seen.has(key)) return;
      seen.add(key);
      const s = rand();
      lines.push(...p, s, 0, 0.42, 0, ...pts[j], s, 1, 0.42, 0);
    });
  });
  return { lines, nodes };
}

/** Órbitas inclinadas, cada uma com um cometa de luz. */
function orbits(rand) {
  const out = [], N = 180;
  [[0.42, 0.2, 1.1], [-0.95, 0.6, 1.16], [1.25, -0.5, 1.13]].forEach(([ax, az, r], n) => {
    const seed = n / 3 + rand() * 0.1;
    const at = (i) => {
      const a = (i / N) * TAU; const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = -z * Math.sin(ax), z1 = z * Math.cos(ax);
      return [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az), z1];
    };
    for (let i = 0; i < N; i++) out.push(...at(i), seed, i / N, 1, 0, ...at(i + 1), seed, (i + 1) / N, 1, 0);
  });
  return out;
}

/** Arcos planos do painel em volta. cut: pontas inclinadas, como no emblema. */
function arc(out, r0, r1, from, to, glow, cut = 0) {
  const n = Math.max(2, Math.ceil((to - from) * 26));
  const at = (r, i) => { const c = r === r1 ? 0 : cut, a = from + c + ((to - from - 2 * c) * i) / n; return [Math.cos(a) * r, Math.sin(a) * r, 0, 0, i / n, glow, 0]; };
  for (let i = 0; i < n; i++) out.push(...at(r0, i), ...at(r1, i), ...at(r1, i + 1), ...at(r0, i), ...at(r1, i + 1), ...at(r0, i + 1));
}
/** As três garras do emblema: mesma posição do ícone do app. */
function claws() {
  const out = [];
  for (let i = 0; i < 3; i++) arc(out, 1.25, 1.325, (i / 3) * TAU + Math.PI / 6 - 0.72, (i / 3) * TAU + Math.PI / 6 + 0.72, 0.85, 0.05);
  return out;
}
function gauges() {
  const out = [];
  arc(out, 1.372, 1.38, 0, TAU, 0.3);
  arc(out, 1.355, 1.397, 0.2, 0.62, 0.8, 0.02);
  arc(out, 1.355, 1.397, 2.5, 2.72, 0.8, 0.02);
  arc(out, 1.355, 1.397, 4.1, 4.9, 0.5, 0.02);
  arc(out, 1.205, 1.211, 0, TAU, 0.22);
  return out;
}
/** A íris em volta do núcleo: abre com a voz. */
function iris() {
  const out = [];
  for (let i = 0; i < 12; i++) arc(out, 0.225, 0.262, (i / 12) * TAU, (i / 12) * TAU + 0.36, i % 3 ? 0.5 : 0.95, 0.03);
  arc(out, 0.3, 0.306, 0, TAU, 0.45);
  for (let i = 0; i < 4; i++) arc(out, 0.335, 0.35, (i / 4) * TAU, (i / 4) * TAU + 0.7, 0.6, 0.03);
  return out;
}
/** Anel de voz: parado é uma régua de marcas; com som, cada marca vira uma barra. */
function voiceRing(rand, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, big = i % 10 === 0, s = rand();
    const w = big ? 0.0062 : 0.0042, r = 1.455, len = big ? 0.06 : 0.026, glow = big ? 0.95 : 0.55;
    const v = (side, tip) => [Math.cos(a) * r - Math.sin(a) * w * side, Math.sin(a) * r + Math.cos(a) * w * side, 0, s, tip, glow, len];
    out.push(...v(-1, 0), ...v(1, 0), ...v(1, 1), ...v(-1, 0), ...v(1, 1), ...v(-1, 1));
  }
  return out;
}
function dust(rand, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(...sph(Math.asin(rand() * 2 - 1), rand() * TAU, 1), rand(), rand(), 0.5, 1.4 + rand() * 1.8);
  return out;
}

// ---------------------------------------------------------------- Programas
const VERT = `
attribute vec3 a_pos; attribute vec4 a_d;
uniform mat3 u_rot;
uniform float u_t, u_e, u_scale, u_fit, u_px, u_flow, u_move, u_talk, u_pull, u_intro, u_kind, u_gain;
varying float v_a; varying float v_hot;
void main() {
  vec3 p = a_pos; float seed = a_d.x, phase = a_d.y, a = a_d.z, hot = 0.0, size = a_d.w;
  if (u_kind > 3.2) {                       // arcos planos do painel
    size = 0.0; a *= 0.5 + 0.55 * phase + u_e * 0.6; hot = phase * phase * 0.35 + u_e * 0.4;
  } else if (u_kind > 2.5) {                // anel de voz
    vec2 dir = normalize(p.xy);
    float th = atan(dir.y, dir.x);
    float amp = pow(0.5 + 0.5 * sin(u_t * (5.0 + 8.0 * seed) + seed * 40.0), 1.4) * (0.45 + 0.55 * sin(th * 3.0 + u_t * 1.6) * sin(th * 2.0 - u_t));
    float grow = u_e * (0.05 + 0.27 * max(0.0, amp));
    p.xy += dir * phase * (a_d.w + grow);
    float sweep = pow(fract((th / 6.2831853) - u_t * 0.09), 9.0);
    a *= 0.5 + sweep * 1.4 + u_e * 0.9; hot = sweep * 0.8 + u_e * phase * 0.7;
    size = 0.0;
  } else if (u_kind > 1.5) {                // poeira em volta: vem para dentro quando ele ouve
    float life = fract(phase + u_t * (0.035 + 0.05 * seed) * mix(1.0, -2.4, u_pull) );
    p *= 1.06 + 0.72 * life; a *= sin(life * 3.14159) * (0.7 + u_e);
  } else {
    float n = sin(p.x * 5.0 + u_t * 1.9) * sin(p.y * 6.0 - u_t * 1.4) + 0.6 * sin(p.z * 7.0 + u_t * 2.3);
    p *= 1.0 + u_move * u_e * (0.05 + 0.07 * n);
  }
  vec3 q = u_rot * p;
  float far = length(q);
  float front = u_kind > 2.5 ? 1.0 : 0.5 + 0.5 * q.z / max(far, 0.001);
  if (u_kind < 0.5) {                       // luz correndo pelas trilhas + onda da fala
    float run = pow(fract(phase * 0.9 - u_t * u_flow * (0.6 + seed) + seed * 7.0), 7.0);
    float ang = acos(clamp(q.z / max(far, 0.001), -1.0, 1.0));
    float wave = exp(-18.0 * pow(ang - fract(u_t * 0.75) * 3.6, 2.0)) * u_talk;
    a *= 0.46 + run * 1.8 + wave * (0.8 + u_e * 1.6) + u_e * 0.35;
    hot = run * 0.75 + wave * 0.6;
  } else if (u_kind < 1.5) {                // cometas
    float tail = fract(phase - u_t * u_flow + seed);
    a *= 0.1 + pow(tail, 9.0) * 1.5; hot = pow(tail, 26.0);
  }
  if (u_kind < 2.5) a *= mix(0.09, 1.0, front * front);
  a *= smoothstep(seed * 0.6, seed * 0.6 + 0.4, u_intro);
  float persp = 3.6 / (3.6 - q.z * u_scale);
  gl_Position = vec4(q.xy * u_scale * persp * u_fit, 0.0, 1.0);
  gl_PointSize = max(1.0, size * u_px * persp * (1.0 + u_e * 0.5));
  v_a = a * u_gain; v_hot = hot;
}`;
const FRAG = `
precision mediump float;
uniform vec3 u_col, u_hot; uniform float u_point, u_add;
varying float v_a; varying float v_hot;
void main() {
  float a = v_a;
  if (u_point > 0.5) a *= smoothstep(1.0, 0.2, length(gl_PointCoord - 0.5) * 2.0);
  a = clamp(a, 0.0, 1.0);
  gl_FragColor = vec4(mix(u_col, u_hot, clamp(v_hot, 0.0, 1.0)) * a, u_add > 0.5 ? a * 0.55 : a);
}`;
const GLOW_VERT = 'attribute vec2 a_q; uniform float u_fit; varying vec2 v_p; void main() { v_p = a_q / u_fit; gl_Position = vec4(a_q, 0.0, 1.0); }';
const GLOW_FRAG = `
precision mediump float;
uniform vec3 u_col, u_hot; uniform float u_e, u_gain, u_add; varying vec2 v_p;
void main() {
  float d = length(v_p);
  float core = exp(-d * d * (34.0 - 20.0 * u_e)) * (0.95 + 0.4 * u_e);
  float halo = exp(-d * 2.3) * (0.3 + 0.34 * u_e);
  float rim = exp(-pow((d - 1.0) * (d < 1.0 ? 5.5 : 9.0), 2.0)) * (0.13 + 0.16 * u_e);
  float a = clamp((core + (halo + rim) * u_gain) * smoothstep(1.85, 1.0, d), 0.0, 1.0);
  gl_FragColor = vec4(mix(u_col, u_hot, clamp(core * 1.15, 0.0, 1.0)) * a, u_add > 0.5 ? a * 0.55 : a);
}`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  const u = {};
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

// Giros em X, Y e Z, nesta ordem (matriz 3×3 por colunas).
function turn(x, y, z) {
  const [a, b, c, d, e, f] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  return [c * e, a * f + b * d * e, b * f - a * d * e, -c * f, a * e - b * d * f, b * e + a * d * f, d, -b * c, a * c];
}

function rgb(name, fallback) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
  return m ? [1, 2, 3].map((i) => parseInt(m[i], 16) / 255) : fallback;
}
const blend = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

let shapes = null; // montadas uma vez só
function buildShapes() {
  const r = random(20261222);
  const c = circuits(r, 150), n = network(r, 150);
  return {
    dots: dots(r, 900), tracks: c.lines, ends: c.nodes, web: n.lines, cells: n.nodes,
    orbits: orbits(r), iris: iris(), claws: claws(), gauges: gauges(), voice: voiceRing(r, 180), dust: dust(r, 110),
  };
}

/** Liga o holograma no canvas. Devolve null se o aparelho não tiver WebGL. */
export function startHologram(canvas, { getMode, onLost }) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  shapes ||= buildShapes();
  let main, glow;
  const buffers = {};
  try {
    main = program(gl, VERT, FRAG);
    glow = program(gl, GLOW_VERT, GLOW_FRAG);
  } catch (err) { console.warn('Holograma indisponível:', err.message); return null; }
  for (const [k, v] of Object.entries(shapes)) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    buffers[k] = { b, n: v.length / 7 };
  }
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(main.p, 'a_pos'), aD = gl.getAttribLocation(main.p, 'a_d'), aQ = gl.getAttribLocation(glow.p, 'a_q');
  gl.enable(gl.BLEND);

  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let raf = 0, last = 0, t = 0, e = 0, talk = 0, think = 0, listen = 0, intro = calm ? 1 : 0;
  let spin = 0.6, inner = 0, ring = 0, visible = true, theme = null, pal = null;
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  const onPointer = (ev) => { if (ev.pointerType === 'mouse') { tilt.tx = (ev.clientY / window.innerHeight - 0.5) * 0.5; tilt.ty = (ev.clientX / window.innerWidth - 0.5) * 0.6; } };

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const W = canvas.width, H = canvas.height, mode = getMode();
    const slow = calm ? 0.12 : 1;
    t += dt * slow;
    talk = ease(talk, mode === 'speaking' ? 1 : 0, dt * 6);
    think = ease(think, mode === 'thinking' ? 1 : 0, dt * 4);
    listen = ease(listen, mode === 'listening' ? 1 : 0, dt * 6);
    let lv = sampleLevel(dt);
    // Sem medida do som (voz do Claude, iPhone), a fala tem um ritmo próprio de sílabas.
    if (mode === 'speaking') lv = Math.max(lv, 0.24 + 0.4 * Math.abs(Math.sin(t * 8.3) * Math.sin(t * 3.1 + 1)));
    if (mode === 'listening') lv = Math.max(lv, 0.1 + 0.05 * Math.sin(t * 4));
    if (mode === 'thinking') lv = Math.max(lv, 0.1);
    e = ease(e, lv, dt * 11);
    intro = Math.min(1, intro + dt / 1.5);
    const pw = e * (calm ? 0.35 : 1);
    spin += dt * slow * (0.16 + think * 1.1 + pw * 0.5) * (1 - listen * 0.6);
    inner -= dt * slow * (0.26 + think * 2.2 + pw * 0.9);
    ring += dt * slow * (0.05 + think * 0.9 + pw * 0.25);
    tilt.x = ease(tilt.x, tilt.tx, dt * 3); tilt.y = ease(tilt.y, tilt.ty, dt * 3);

    if (theme !== document.documentElement.dataset.theme) {
      theme = document.documentElement.dataset.theme;
      const light = theme === 'light', c = rgb('--c-jarvis', [0.18, 0.86, 1]);
      pal = { light, c, gold: rgb('--orange', [1, 0.71, 0.28]), hot: light ? blend(c, [0, 0.12, 0.2], 0.55) : blend(c, [1, 1, 1], 0.78) };
    }
    const { light } = pal;
    const col = blend(blend(pal.c, pal.gold, think), pal.hot, light ? 0 : listen * 0.3);
    const hot = blend(pal.hot, light ? pal.gold : [1, 0.95, 0.82], think);
    const fit = 0.508, breath = 1 + 0.012 * Math.sin(t * 1.3) - listen * 0.05 + pw * 0.05, grow = 0.72 + 0.28 * (1 - Math.pow(1 - intro, 3));

    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (light) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE);

    gl.useProgram(glow.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(aQ);
    gl.vertexAttribPointer(aQ, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(glow.u.u_fit, fit * breath * grow);
    gl.uniform1f(glow.u.u_e, pw);
    gl.uniform1f(glow.u.u_gain, (light ? 0.6 : 1) * intro);
    gl.uniform1f(glow.u.u_add, light ? 0 : 1);
    gl.uniform3fv(glow.u.u_col, col);
    gl.uniform3fv(glow.u.u_hot, light ? [1, 1, 1] : hot);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(aQ);

    const { u } = main;
    gl.useProgram(main.p);
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aD);
    gl.uniform1f(u.u_t, t); gl.uniform1f(u.u_e, pw); gl.uniform1f(u.u_talk, talk); gl.uniform1f(u.u_pull, listen); gl.uniform1f(u.u_intro, intro * 1.05);
    gl.uniform1f(u.u_fit, fit); gl.uniform1f(u.u_px, W / 700); gl.uniform1f(u.u_add, light ? 0 : 1); gl.uniform3fv(u.u_hot, hot);
    const layer = (name, type, { rot, scale = breath * grow, kind = 0, move = 1, flow = 0.25, gain = 1, tint = col }) => {
      const { b, n } = buffers[name];
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 28, 0);
      gl.vertexAttribPointer(aD, 4, gl.FLOAT, false, 28, 12);
      gl.uniformMatrix3fv(u.u_rot, false, rot);
      gl.uniform1f(u.u_scale, scale); gl.uniform1f(u.u_kind, kind); gl.uniform1f(u.u_move, move); gl.uniform1f(u.u_flow, flow);
      gl.uniform1f(u.u_gain, gain * (light ? 1.25 : 1)); gl.uniform1f(u.u_point, type === gl.POINTS ? 1 : 0); gl.uniform3fv(u.u_col, tint);
      gl.drawArrays(type, 0, n);
    };
    const lean = 0.32 + Math.sin(t * 0.19) * 0.1 + tilt.x;
    const shell = turn(lean, spin + tilt.y, 0.12), web = turn(-lean * 0.7, inner + tilt.y, 0.3);
    layer('dots', gl.POINTS, { rot: shell, flow: 0.12 });
    layer('tracks', gl.LINES, { rot: shell, flow: 0.22 + think * 0.5 });
    layer('ends', gl.POINTS, { rot: shell, flow: 0.22 + think * 0.5 });
    layer('web', gl.LINES, { rot: web, move: 2.4, flow: 0.4 + think, tint: blend(col, hot, 0.25) });
    layer('cells', gl.POINTS, { rot: web, move: 2.4, flow: 0.4 + think });
    layer('orbits', gl.LINES, { rot: turn(tilt.x * 0.6 + Math.sin(t * 0.13) * 0.15, tilt.y * 0.6 + t * 0.07, 0), kind: 1, flow: 0.2 + think * 0.6 + pw * 0.2 });
    layer('dust', gl.POINTS, { rot: turn(0.2, spin * 0.4, 0), kind: 2 });
    // Painel plano: gira devagar e acompanha a inclinação do mouse, para dar profundidade.
    const flat = (z) => turn(tilt.x * 0.7, tilt.y * 0.7, z);
    const open = grow * (1 + pw * 0.02);
    layer('iris', gl.TRIANGLES, { rot: flat(-ring * 3 - inner * 0.4), kind: 3.4, scale: open * (0.94 + pw * 0.55 + listen * 0.22), tint: blend(col, hot, 0.35) });
    layer('claws', gl.TRIANGLES, { rot: flat(ring), kind: 3.4, scale: open });
    layer('gauges', gl.TRIANGLES, { rot: flat(-ring * 1.7), kind: 3.4, scale: open });
    layer('voice', gl.TRIANGLES, { rot: flat(0), kind: 3, scale: open });
  }
  const run = () => { cancelAnimationFrame(raf); if (visible) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  // Fora da tela, para de desenhar e economiza bateria.
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(([x]) => { visible = x.isIntersecting; run(); }) : null;
  io?.observe(canvas);
  const lost = (ev) => { ev.preventDefault(); cancelAnimationFrame(raf); onLost?.(); };
  canvas.addEventListener('webglcontextlost', lost);
  window.addEventListener('pointermove', onPointer, { passive: true });
  run();
  return () => {
    cancelAnimationFrame(raf);
    io?.disconnect();
    window.removeEventListener('pointermove', onPointer);
    canvas.removeEventListener('webglcontextlost', lost);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
