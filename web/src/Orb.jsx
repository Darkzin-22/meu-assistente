import { useEffect, useRef, useState } from 'react';
import Mark from './Mark.jsx';
import { startHologram } from './hologram.js';

/** O Jarvis: holograma que gira sozinho, ouve, pensa e fala. Sem WebGL, mostra o emblema. */
export default function Orb({ size = 300 }) {
  const ref = useRef(null);
  const modeRef = useRef('idle');
  const [mode, setMode] = useState('idle');
  const [flat, setFlat] = useState(false);
  const [round, setRound] = useState(0); // o iPhone pode descartar o desenho em segundo plano: monta de novo

  useEffect(() => {
    const set = (m) => { modeRef.current = m; setMode(m); };
    const onListen = (e) => { if (e.detail) set('listening'); else if (modeRef.current === 'listening') set('idle'); };
    const onSpeak = (e) => set(e.detail ? 'speaking' : 'idle');
    const onThink = (e) => { if (modeRef.current !== 'speaking') set(e.detail ? 'thinking' : 'idle'); };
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
    if (!ref.current) return undefined;
    let t = 0;
    const stop = startHologram(ref.current, { getMode: () => modeRef.current, onLost: () => { t = setTimeout(() => (round < 5 ? setRound(round + 1) : setFlat(true)), 300); } });
    if (!stop) setFlat(true);
    return () => { clearTimeout(t); stop?.(); };
  }, [round]);

  // O desenho é maior que o espaço que ocupa, para a voz e o brilho não serem cortados.
  const css = Math.round(size * 1.22), dpr = Math.min(window.devicePixelRatio || 1, 2);
  return (
    <div className={`orb orb-${mode}`} style={{ width: size, height: size }} role="img" aria-label="Jarvis">
      {flat ? <Mark size={Math.round(size * 0.8)} /> : <canvas key={round} ref={ref} width={css * dpr} height={css * dpr} style={{ width: css, height: css, margin: (size - css) / 2 }} />}
    </div>
  );
}
