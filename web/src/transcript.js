// Junta os resultados do reconhecimento de voz sem repetir palavras.
// No iPhone, cada resultado pode trazer o texto ACUMULADO ("gastei", "gastei vinte", "gastei vinte reais");
// em outros navegadores, cada resultado traz só o trecho novo. Esta função funciona nos dois casos.
export function mergeTranscripts(parts) {
  let acc = '';
  for (const raw of parts) {
    const t = String(raw || '').trim();
    if (!t) continue;
    const a = acc.toLowerCase(), b = t.toLowerCase();
    if (!acc) acc = t;
    else if (b.startsWith(a)) acc = t; // resultado acumulado: substitui
    else if (a.endsWith(b) || a.includes(b)) continue; // repetido
    else acc = `${acc} ${t}`;
  }
  return acc.replace(/\s+/g, ' ').trim();
}

/** Lê o evento do reconhecimento e devolve o texto atual da sessão. */
export function transcriptFromEvent(results) {
  const parts = [];
  for (let i = 0; i < results.length; i++) parts.push(results[i][0].transcript);
  return mergeTranscripts(parts);
}
