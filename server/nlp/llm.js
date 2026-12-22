import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { config } from '../config.js';
import { ACTION_TYPES } from './schema.js';
import { SYSTEM, buildPrompt, readAnswer } from './brain.js';

// Esquema "relaxado" enviado à IA (sem regex/limites); a validação rígida acontece depois, em validateAction().
const s = z.string().nullable();
const nn = z.number().nullable();
const LlmAction = z.object({
  type: z.enum(ACTION_TYPES),
  description: s, amount: nn, category: s, date: s, installments: nn,
  title: s, time: s, duration_min: nn, location: s,
  name: s, frequency: z.enum(['weekly', 'monthly', 'yearly', 'days']).nullable(), interval: nn, day_of_month: nn, month: nn, start_date: s,
  kind: z.enum(['subscription', 'fixed']).nullable(),
  direction: z.enum(['expense', 'income']).nullable(),
  target: z.object({ text: s, date: s, time: s, category: s, amount: nn }).nullable(),
  changes: z.object({ amount: nn, description: s, title: s, category: s, date: s, time: s, day_of_month: nn }).nullable(),
  period: z.object({ start: s, end: s }).nullable(),
  within_days: nn, text: s, question: s,
  missing: z.array(z.string()).nullable(),
});
const LlmResult = z.object({ reply: s, web_query: s, actions: z.array(LlmAction) });

const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-6', 'claude-sonnet-5-5']);

let client = null;
function getClient() {
  if (!client) client = new Anthropic({ apiKey: config.anthropicKey, timeout: 45_000, maxRetries: 1 });
  return client;
}

export function claudeAvailable() {
  return Boolean(config.anthropicKey);
}

/** Mensagem quando não há IA configurada. */
export const AI_OFF_MESSAGE = 'Esse não parece um comando de finanças ou agenda. Para conversar sobre qualquer assunto aqui, falta configurar a chave da IA no servidor.';
/** A versão do servidor não pesquisa na internet. */
export const canSearch = () => false;
export async function searchWithClaude() { throw new Error('Pesquisa indisponível.'); }

/**
 * Entende a mensagem: devolve { actions, reply, web_query } já validados.
 * Lança erro em falha de rede/API para que o chamador use o interpretador local.
 */
export async function thinkWithClaude(text, ctx) {
  const params = {
    model: config.claudeModel,
    max_tokens: 8000,
    system: SYSTEM,
    output_config: { effort: config.claudeEffort, format: betaZodOutputFormat(LlmResult) },
    messages: [{ role: 'user', content: buildPrompt(text, ctx, { canSearch: false }) }],
  };
  if (FALLBACK_MODELS.has(config.claudeModel)) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }
  const res = await getClient().beta.messages.parse(params);
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('A IA recusou o pedido.'), { userMessage: 'Nesse assunto eu não posso ajudar.' });
  if (res.stop_reason === 'max_tokens') throw new Error('Resposta da IA incompleta.');
  if (res.stop_reason === 'schema_enforcement_failed') throw new Error('Resposta da IA fora do formato.');
  return readAnswer({ ...res.parsed_output, web_query: null });
}

// Ler fotos de notas só existe na versão que abre dentro do Claude.
export const canReadPhotos = () => false;
export const photoTypes = () => '';
export async function readPhoto() { throw new Error('Leitura de fotos indisponível nesta versão.'); }
