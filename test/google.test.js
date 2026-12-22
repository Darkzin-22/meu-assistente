// Contas do Google (versão do Claude): leitura segura do que vem de fora e separação do histórico.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ||= Object.assign(new EventTarget(), {});
const { mailsOf, eventsOf, mergeEvents, problem } = await import('../web/src/claude/google.js');
const TZ = 'America/Sao_Paulo';

test('e-mails: nome, assunto e trecho limpos; link só do Gmail', () => {
  const [a, b] = mailsOf({ threads: [
    { id: '1', viewUrl: 'https://mail.google.com/mail/#all/1', messages: [{ sender: 'x@x.com', subject: 'antigo' }, { sender: 'ana@x.com', subject: 'Reunião &amp; almoço', snippet: 'Oi\n\u200b\u200b  Eduardo', date: '2026-12-22T12:00:00Z', addressDisplayNames: [{ displayName: 'Ana', emailAddress: 'ana@x.com' }] }] },
    { id: '2', viewUrl: 'javascript:alert(1)', messages: [{ viewUrl: 'https://golpe.com/mail.google.com' }] },
    { messages: [] },
  ] });
  assert.deepEqual([a.from, a.subject, a.snippet, a.url], ['Ana', 'Reunião & almoço', 'Oi Eduardo', 'https://mail.google.com/mail/#all/1']);
  assert.deepEqual([b.from, b.subject, b.url], ['Remetente desconhecido', '(sem assunto)', null]);
  for (const x of [null, {}, { threads: 'x' }, { threads: [null] }]) assert.deepEqual(mailsOf(x), []);
});

test('agenda: fuso do usuário, dia inteiro com vários dias, recusados e cancelados de fora', () => {
  const list = eventsOf({ events: [
    { id: 'a', summary: 'Médico', start: { dateTime: '2026-12-23T01:30:00Z' }, end: { dateTime: '2026-12-23T02:00:00Z' }, htmlLink: 'https://www.google.com/calendar/event?eid=1' },
    { id: 'b', summary: 'Viagem', start: { date: '2026-12-24' }, end: { date: '2026-12-27' } },
    { id: 'c', summary: 'Cancelado', status: 'cancelled', start: { date: '2026-12-24' } },
    { id: 'd', summary: 'Recusado', start: { date: '2026-12-24' }, attendees: [{ self: true, responseStatus: 'declined' }] },
    { id: 'e', summary: 'Sem data' }, null,
  ] }, TZ);
  assert.deepEqual(list.map((e) => [e.title, e.date, e.time, e.end]), [['Médico', '2026-12-22', '22:30', '23:00'], ['Viagem', '2026-12-24', null, null], ['Viagem', '2026-12-25', null, null], ['Viagem', '2026-12-26', null, null]]);
  assert.equal(new Set(list.map((e) => e.id)).size, 4);
  assert.equal(list[0].url, 'https://www.google.com/calendar/event?eid=1');
});

test('as duas agendas juntas, em ordem e sem repetir', () => {
  const mine = [{ id: 1, title: 'Médico', date: '2026-12-22', time: '22:30' }, { id: 2, title: 'Dentista', date: '2026-12-23', time: '15:00' }];
  const google = [{ id: 'g-1', title: 'medico', date: '2026-12-22', time: '22:30' }, { id: 'g-2', title: 'Reunião', date: '2026-12-23', time: '09:00' }];
  assert.deepEqual(mergeEvents(mine, google).map((e) => e.id), [1, 'g-2', 2]);
});

test('cada falha tem explicação e saída', () => {
  assert.ok(problem('server_not_connected').link);
  assert.ok(problem('needs_reauth').link);
  assert.equal(problem('approval_required').action, 'Aprovar');
  assert.equal(problem('server_unavailable').action, 'Tentar de novo');
  assert.equal(problem('not_granted').action, 'Permitir');
});
