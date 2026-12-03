import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speechText } from '../web/src/speech.js';

test('fala: valores em reais por extenso e texto limpo', () => {
  assert.equal(speechText('Registrado: Almoço — R$ 45,00 em Alimentação (hoje).'), 'Registrado: Almoço, 45 reais em Alimentação, hoje.');
  assert.equal(speechText('Saldo: R$ 1.234,50'), 'Saldo: 1234 reais e 50 centavos.');
  assert.equal(speechText('Custa R$ 1,00'), 'Custa 1 real.');
  assert.equal(speechText('Faltaram -R$ 47,00'), 'Faltaram menos 47 reais.');
  assert.equal(speechText('Taxa de R$ 0,90'), 'Taxa de 90 centavos.');
  assert.equal(speechText('Compromissos:\n• Mercado — hoje às 16:00\n• Dentista — amanhã'), 'Compromissos: Mercado, hoje às 16:00. Dentista, amanhã.');
});
