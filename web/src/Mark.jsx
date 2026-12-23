import { CLAWS, IRIS, CORE } from './mark.js';

/** Emblema do Jarvis. simple: só garras e núcleo, para tamanhos pequenos. */
export default function Mark({ size = 24, simple = false, className = '' }) {
  return (
    <svg className={`mark ${className}`} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <path className="mark-claws" d={CLAWS} fill="currentColor" />
      {!simple && <path className="mark-iris" d={IRIS} fill="currentColor" />}
      <circle className="mark-core" cx="50" cy="50" r={simple ? 14 : CORE} fill="currentColor" />
    </svg>
  );
}
