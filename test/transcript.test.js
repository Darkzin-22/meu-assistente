import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeTranscripts } from '../web/src/transcript.js';

test('iPhone: resultados acumulados não repetem palavras', () => {
  assert.equal(mergeTranscripts(['gastei', 'gastei vinte', 'gastei vinte reais no almoço']), 'gastei vinte reais no almoço');
});
test('Chrome: resultados em trechos são concatenados', () => {
  assert.equal(mergeTranscripts(['gastei vinte reais', ' no almoço']), 'gastei vinte reais no almoço');
});
test('trecho repetido é ignorado', () => {
  assert.equal(mergeTranscripts(['marque dentista sexta', 'sexta']), 'marque dentista sexta');
});
test('maiúsculas/minúsculas e espaços', () => {
  assert.equal(mergeTranscripts(['Gastei', 'gastei 20 reais ', '']), 'gastei 20 reais');
});
