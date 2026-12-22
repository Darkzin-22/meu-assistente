// Leitura da resposta da IA e escolha entre resposta imediata (local) e IA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { parseAnswerText, partialReply, isSureLocal, plainReply, buildPrompt } from '../server/nlp/brain.js';
import { parseLocal } from '../server/nlp/parse-local.js';

const ctx = { timezone: 'America/Sao_Paulo', now: DateTime.fromISO('2026-11-23T09:00:00', { zone: 'America/Sao_Paulo' }), recurrences: ['Netflix'] };
const sure = (t) => isSureLocal(t, parseLocal(t, ctx).actions);

test('comandos simples são resolvidos na hora', () => {
  for (const t of ['Gastei 30 reais no almoço', 'Marque dentista amanhã às 15h', 'Qual é meu saldo?', 'Quanto gastei esse mês?', 'Bom dia, Jarvis', 'Que horas são?', 'Como está o tempo?', 'Quanto é 25 vezes 4?', 'Quais compromissos tenho hoje?']) assert.equal(sure(t), true, t);
});

test('conversa, conselho e frases ambíguas vão para a IA', () => {
  for (const t of ['Será que vale a pena gastar 200 reais num tênis?', 'Me dá uma dica para economizar', 'Quem foi Santos Dumont?', 'Na verdade foi 30 reais', 'Apaga esse', 'Vai chover em Curitiba amanhã?', 'O que você acha do meu mês?', 'Tudo bem com você?', 'Marque dentista amanhã']) assert.equal(sure(t), false, t);
});

test('resposta com crases ou texto em volta é lida; ação inválida é descartada', () => {
  const r = parseAnswerText('```json\n{"reply":"Certo.","actions":[{"type":"create_expense","description":"Café","amount":8,"date":"2026-11-23"},{"type":"apagar_tudo"}]}\n```');
  assert.equal(r.actions.length, 1);
  assert.equal(r.actions[0].amount, 8);
  assert.equal(r.reply, 'Certo.');
});

test('só ações inválidas, JSON cortado ou vazio → erro (nunca finge que fez)', () => {
  assert.throws(() => parseAnswerText('{"reply":"Feito!","actions":[{"type":"apagar_tudo"}]}'));
  assert.throws(() => parseAnswerText('{"reply":"cort'));
  assert.throws(() => parseAnswerText('{"reply":null,"actions":[]}'));
});

test('texto puro vira conversa', () => {
  assert.equal(parseAnswerText('Olá, **Eduardo**.').reply, 'Olá, Eduardo.');
  assert.equal(plainReply('## Título\n- item'), 'Título\nitem');
});

test('resposta parcial aparece enquanto chega', () => {
  assert.equal(partialReply('{"reply":"Que tal um caf'), 'Que tal um caf');
  assert.equal(partialReply('{"reply":"Ele disse \\"oi\\" e s\\'), 'Ele disse "oi" e s');
  assert.equal(partialReply('{"act'), '');
});

test('memória por comando direto, sem IA', () => {
  const a = parseLocal('Guarde que eu prefiro reuniões de manhã.', ctx).actions[0];
  assert.equal(a.type, 'remember');
  assert.equal(a.text, 'Eu prefiro reuniões de manhã');
});

test('o prompt separa o contexto da mensagem', () => {
  const p = buildPrompt('oi', { userName: 'Eduardo', nowLabel: 'x', timezone: 'y', today: 'z', categories: ['A'], eventCategories: ['B'], history: [{ user: 'oi', jarvis: 'olá' }] }, { canSearch: true });
  assert.match(p, /<contexto>[\s\S]*Usuário: oi\nJarvis: olá[\s\S]*disponível \(use web_query\)[\s\S]*<\/contexto>\n\nMensagem do usuário: """oi"""$/);
});
