// IA do Jarvis na versão que abre dentro do Claude: usa o plano de quem está vendo a página, sem chave de API.
// Substitui server/nlp/llm.js. A resposta passa pela mesma validação do servidor (brain.js).
import { use, within, known, giveUp } from './bridge.js';
import { SYSTEM, FORMAT_REMINDER, buildPrompt, parseAnswerText, partialReply, plainReply } from '../../../server/nlp/brain.js';

const MODEL = { model: 'claude-opus-5-6', modelTier: 'default', effort: 'low', cache: false };
const TIMEOUT = 90_000;

export const AI_OFF_MESSAGE = 'A conversa com a IA não está liberada nesta tela. Abra o Jarvis pelo claude.ai com a sua conta e permita o uso do Claude quando ele perguntar. Os comandos de finanças e agenda continuam funcionando.';

export const claudeAvailable = () => known('sample') !== null;

let search = null; // null = ainda não verificado
export const canSearch = () => search !== false;
async function checkSearch(sample) {
  if (search !== null) return search;
  try { search = Boolean((await sample.limits())?.webSearch); } catch { search = false; }
  return search;
}

const MESSAGES = {
  rate_limited: 'Cheguei ao limite de uso do seu plano Claude por agora. Finanças e agenda continuam funcionando; para conversar, tente de novo daqui a pouco.',
  refused: 'Nesse assunto eu não posso ajudar.',
  not_granted: AI_OFF_MESSAGE,
  sampling_disabled: AI_OFF_MESSAGE,
  capability_disabled: AI_OFF_MESSAGE,
};

function fail(err) {
  const code = err?.code || '';
  if (['not_granted', 'sampling_disabled', 'capability_disabled'].includes(code)) giveUp('sample');
  const e = new Error(code || err?.message || 'IA indisponível');
  e.userMessage = MESSAGES[code];
  return e;
}

const partial = (detail) => window.dispatchEvent(new CustomEvent('jarvis:partial', { detail }));
const status = (detail) => window.dispatchEvent(new CustomEvent('jarvis:status', { detail }));

async function ask(input, opts = {}) {
  const sample = known('sample') || (await within('sample', 20_000));
  if (!sample) throw fail({ code: known('sample') === null ? 'not_granted' : 'timeout' });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    return await sample(input, { ...MODEL, signal: ctl.signal, ...opts });
  } catch (err) {
    throw fail(err);
  } finally { clearTimeout(timer); }
}

/** Entende a mensagem: { actions, reply, web_query } já validados. */
export async function thinkWithClaude(text, ctx) {
  const sample = known('sample') || (await within('sample', 20_000));
  const web = sample ? await checkSearch(sample) : false;
  const prompt = `${SYSTEM}\n\n${buildPrompt(text, ctx, { canSearch: web })}\n\n${FORMAT_REMINDER}`;
  const r = await ask(prompt, { onText: ({ text: soFar }) => { const p = partialReply(soFar); if (p) partial(p); } });
  if (r.truncated) throw new Error('Resposta da IA incompleta.');
  return parseAnswerText(r.text);
}

/** Pesquisa na internet. Vai só a pergunta: nenhum dado do usuário entra neste pedido. */
export async function searchWithClaude(query) {
  status('Pesquisando na internet…');
  const r = await ask(
    `Pesquise na internet e responda em português do Brasil, em até 4 frases curtas, como um mordomo falando em voz alta: sem markdown, sem listas, sem links no texto. Diga a data da informação quando importar. Se não encontrar, diga com franqueza.\n\nPergunta: ${query}`,
    { webSearch: true, onText: ({ text: soFar }) => partial(plainReply(soFar)) },
  );
  const sources = (Array.isArray(r.sources) ? r.sources : [])
    .filter((s) => /^https:\/\//i.test(s?.url || ''))
    .slice(0, 4)
    .map((s) => ({ url: String(s.url), title: String(s.title || s.url).slice(0, 90) }));
  const out = plainReply(r.text);
  if (!out) throw new Error('Pesquisa vazia.');
  return { text: out, sources };
}

/** Clima atual de uma cidade (a página não pode consultar serviços de clima diretamente). */
export async function weatherWithClaude(city) {
  const r = await ask(
    `Pesquise na internet a previsão do tempo de HOJE e as condições de agora em: ${city}.
Responda SOMENTE com um objeto JSON: {"city":"Cidade, UF","lat":número,"lon":número,"temp":graus Celsius agora,"feels":sensação,"humidity":0-100,"wind":km/h,"kind":"clear|partly|cloudy|fog|drizzle|rain|snow|storm","desc":"condição em português, minúsculas","max":número,"min":número,"rain":chance de chuva 0-100 ou null}
Se não encontrar um número, use null. Se a cidade não existir, responda {"city":null}.`,
    { webSearch: true },
  );
  const t = r.text, a = t.indexOf('{'), b = t.lastIndexOf('}');
  let j = null;
  try { j = JSON.parse(t.slice(a, b + 1)); } catch { /* fora do formato */ }
  return j;
}

use('sample').then((s) => s && checkSearch(s));
