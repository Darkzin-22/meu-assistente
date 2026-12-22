// E-mails e Google Agenda. Só existem no Jarvis que abre dentro do Claude, com a autorização do usuário:
// naquela versão, web/src/claude/google.js entra no lugar deste arquivo.
// Tudo o que vem de lá foi escrito por outras pessoas. Por isso volta em "external": aparece na tela e é falado,
// mas não é salvo no histórico nem enviado para a IA que cria ações.
const OFF = 'Ver e-mails só funciona no Jarvis que abre dentro do Claude, com a sua conta do Google conectada.';

/** Resposta para "tenho e-mails novos?". mode: null | 'summary'. */
export async function mailAnswer() { return { type: 'answer', message: OFF }; }
/** Compromissos do Google Agenda no período (e com estas palavras, se houver), em texto, ou ''. */
export async function calendarText() { return ''; }
/** O que o Google acrescenta ao resumo do dia, ou ''. */
export async function briefingExtra() { return ''; }
