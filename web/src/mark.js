// Emblema do Jarvis: o mesmo desenho na abertura, no topo do app, no lugar da esfera (sem WebGL) e no ícone do app.
const at = (r, deg) => { const a = (deg * Math.PI) / 180; return `${(50 + Math.cos(a) * r).toFixed(2)} ${(50 + Math.sin(a) * r).toFixed(2)}`; };
/** Setor de anel com as pontas inclinadas. */
function claw(r0, r1, from, to, cut) {
  return `M${at(r1, from)}A${r1} ${r1} 0 0 1 ${at(r1, to)}L${at(r0, to - cut)}A${r0} ${r0} 0 0 0 ${at(r0, from + cut)}Z`;
}
/** Três garras em volta do núcleo (preenchidas). */
export const CLAWS = [0, 1, 2].map((i) => claw(33.5, 43, i * 120 - 90 - 47, i * 120 - 90 + 47, 6)).join('');
/** A íris segmentada em volta do núcleo (preenchida). */
export const IRIS = Array.from({ length: 9 }, (_, i) => claw(20, 25.5, i * 40 - 90 - 14, i * 40 - 90 + 14, 2)).join('');
export const CORE = 10.5;
