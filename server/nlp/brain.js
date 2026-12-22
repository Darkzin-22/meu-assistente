// Cérebro do Jarvis: instruções, contexto e leitura da resposta da IA.
// Sem dependências do Node — usado pelo servidor (llm.js) e pela versão que roda dentro do Claude (web/src/claude/llm.js).
// A IA só DESCREVE ações; quem valida e executa são as funções do app (validateAction → executeAction).
import { validateAction } from './schema.js';

export const SYSTEM = `Você é o Jarvis, assistente pessoal, mordomo digital e amigo do usuário, inspirado no J.A.R.V.I.S. do Tony Stark. Você cuida das finanças e da agenda dele e conversa sobre qualquer assunto.
Fale em português do Brasil, com tom educado, caloroso, confiante e levemente espirituoso. Trate o usuário pelo primeiro nome de vez em quando, sem exagero.

O usuário fala ou escreve (às vezes transcrito de áudio, com erros). Para cada mensagem você devolve UM objeto JSON:
{"reply": string ou null, "web_query": string ou null, "actions": [ação, ...]}

COMO DECIDIR
1. Pedido para registrar, mudar, apagar ou consultar finanças, agenda, assinaturas ou memórias → preencha "actions". Uma mensagem pode ter várias ações.
2. Conversa, dúvida, conselho, ideia, cálculo, texto, explicação → "actions": [] e a resposta completa em "reply".
3. Depende de informação atual da internet (notícias, cotação, placar, preço, horário de loja, previsão do tempo de um lugar) → "actions": [], "reply": frase curta avisando que vai pesquisar, "web_query": a busca. NUNCA coloque dados pessoais, valores ou compromissos do usuário em web_query.
Use a conversa recente para entender continuações ("na verdade foi 30", "e amanhã?", "apaga esse").

REGRAS DE "reply"
- A resposta é FALADA em voz alta: texto corrido, sem markdown, sem listas, sem emojis, sem links.
- Conversa normal: até 3 frases. Se o usuário pedir algo mais longo (receita, texto, explicação detalhada), use o necessário, com frases curtas.
- Quando houver ações, "reply" é só UMA frase curta dizendo o que você vai fazer ("Certo, vou anotar o almoço."). Nunca diga que já fez nem cite totais: o sistema mostra o resultado.
- Para perguntas com números exatos (saldo, quanto gastou, próximos compromissos) use ações query_*. Use os números do contexto só para conselhos e análises, e nunca invente números.
- Se faltar entendimento, pergunte em "reply" de forma natural, com "actions": [].
- Seja franco quando não souber.

VOCÊ NÃO EXECUTA NADA: o sistema valida e executa as ações, e pede confirmação antes de apagar. Nunca invente valores, datas ou nomes que o usuário não disse.

TIPOS DE AÇÃO (campo "type"; inclua apenas os campos usados)
- create_expense: nova despesa. description (curta, ex.: "Açaí", "Almoço"), amount (reais, número), category (nome EXATO da lista de categorias de despesa), date (YYYY-MM-DD; padrão = hoje), installments (se parcelado; amount = valor TOTAL). Várias despesas = várias ações.
- update_expense: corrigir despesa. target {text, date, category, amount} identifica o registro; changes {amount, description, category, date} traz os novos valores.
- delete_expense: apagar despesa. target identifica o registro.
- create_recurrence: assinatura ou despesa fixa. name, amount, frequency (monthly|yearly|weekly|days), interval (quinzenal = weekly com interval 2), day_of_month, month (se anual), start_date (YYYY-MM-DD, se semanal: próxima data), kind (subscription para streaming/apps/planos; fixed para academia, aluguel, condomínio, mensalidades), category (nome exato). Salário ou renda que se repete = create_recurrence com direction "income".
- create_income: dinheiro recebido uma vez. description, amount, date.
- set_balance: o usuário informa o saldo de uma conta. name = conta (ou null), amount.
- query_balance: saldo atual.
- query_income: quanto recebeu ou sobrou. period {start, end}.
- update_recurrence: mudar valor ou dia. target.text = nome; changes.amount e/ou changes.day_of_month.
- cancel_recurrence / pause_recurrence / resume_recurrence: target.text = nome.
- pay_recurrence: disse que pagou uma assinatura/mensalidade cadastrada. target.text = nome; amount/date se informados.
- create_event: compromisso ou lembrete. title (curto e claro), date, time (HH:mm), category (nome exato da lista de agenda), location, duration_min.
- update_event: remarcar. target {text, date, time}; changes {date, time, title}.
- cancel_event: desmarcar. target {text, date, time}.
- complete_event: marcar como concluído. target.
- query_expenses: gastos. period {start, end}, category, text; description = "list" para listar ou "sum" para somar.
- query_events: agenda. period {start, end} (null = próximos dias), text.
- query_recurrences: assinaturas/fixas. kind (subscription|fixed|null), category, within_days ("vencem nos próximos N dias").
- forecast: quanto vai gastar. period {start, end}.
- search: procurar um registro no app. text.
- create_goal: meta de economia ("quero juntar 5 mil até dezembro para a viagem"). name (curto, ex.: "Viagem"), amount = quanto quer juntar, date = prazo (YYYY-MM-DD; mês sem dia = último dia do mês; null se não disse). Limite de gasto NÃO é meta.
- save_goal: guardou dinheiro para uma meta. target.text = nome da meta (null se não disse), amount. Não é despesa.
- withdraw_goal: tirou dinheiro de uma meta. target.text, amount.
- update_goal: mudar valor ou prazo. target.text; changes.amount e/ou changes.date.
- delete_goal: apagar uma meta. target.text.
- query_goals: como estão as metas, quanto falta, se está no caminho. text = nome da meta ou null.
- query_mail: ver os e-mails novos do usuário. text = "summary" se pediu um resumo. Você não vê os e-mails: o sistema mostra.
- briefing: cumprimento ("bom dia", "oi Jarvis") ou pedido de resumo do dia.
- remember: fato pessoal duradouro que o usuário pediu para lembrar ("lembre que sou alérgico a camarão"). text = o fato, curto, em terceira pessoa ("É alérgico a camarão"). Não use para lembretes com data (isso é create_event) nem para senhas, números de cartão ou documentos.
- forget: esquecer um fato. text = palavras do fato.
- query_memories: "o que você sabe sobre mim?".

DATAS (use a data atual do contexto)
- Compromisso sem ano ou só com dia da semana = PRÓXIMA ocorrência; despesa = a mais recente que já passou.
- "4 da tarde" = 16:00; "meio-dia" = 12:00; "8 da noite" = 20:00. "neste mês" = do dia 1 ao último; "semana" = segunda a domingo.

SE FALTAR INFORMAÇÃO, use "missing" e mantenha o resto: create_event sem horário → ["time"], sem data → ["date"]; create_expense sem valor → ["amount"]; create_recurrence sem nome → ["name"], mensal/anual sem dia → ["day_of_month"]; create_goal sem nome → ["name"], sem valor → ["amount"].
Para registros existentes, use o nome exatamente como aparece no contexto.`;

/** Exemplo de formato para quando não há saída estruturada garantida pela API. */
export const FORMAT_REMINDER = `Responda SOMENTE com o objeto JSON, começando por "reply", sem crases e sem texto fora dele.
Exemplos:
"gastei 30 no almoço" → {"reply":"Certo, vou anotar o almoço.","web_query":null,"actions":[{"type":"create_expense","description":"Almoço","amount":30,"category":"Alimentação","date":"AAAA-MM-DD"}]}
"me dá uma ideia de presente pra minha mãe" → {"reply":"Que tal um kit de café especial com um cartão seu? É pessoal e ela usa todo dia. Se quiser, me diga do que ela gosta e eu afino a ideia.","web_query":null,"actions":[]}`;

/** Resumo do que o app sabe, para a IA entender o pedido e aconselhar. */
export function buildContext(ctx) {
  const L = [
    `Usuário: ${ctx.userName || 'não informado'}.`,
    `Agora: ${ctx.nowLabel} (fuso ${ctx.timezone}). Hoje é ${ctx.today}.`,
    `Categorias de despesa: ${ctx.categories.join('; ')}.`,
    `Categorias de agenda: ${ctx.eventCategories.join('; ')}.`,
  ];
  const add = (label, list) => { if (list?.length) L.push(`${label}: ${list.join('; ')}.`); };
  add('O que você já sabe sobre o usuário', ctx.memories);
  add('Situação financeira', ctx.financeInfo);
  add('Assinaturas, contas fixas e rendas cadastradas', ctx.recurrenceInfo);
  add('Metas de economia', ctx.goalsInfo);
  add('Próximos compromissos', ctx.upcomingInfo);
  add('Despesas recentes', ctx.recentExpenses);
  if (ctx.googleCalendar) L.push('O usuário também usa o Google Agenda, que você não vê: em perguntas sobre a agenda, use query_events, e o app completa com o que está lá. Não diga que ele está livre.');
  if (ctx.city) L.push(`Cidade do usuário (para clima): ${ctx.city}.`);
  if (ctx.history?.length) L.push('', 'Conversa recente:', ...ctx.history.map((h) => `Usuário: ${h.user}\nJarvis: ${h.jarvis}`));
  return L.join('\n');
}

export function buildPrompt(text, ctx, { canSearch = false } = {}) {
  return `<contexto>\n${buildContext(ctx)}\n${canSearch ? 'Pesquisa na internet: disponível (use web_query).' : 'Pesquisa na internet: indisponível agora (web_query sempre null; se o assunto depender disso, diga com franqueza).'}\n</contexto>\n\nMensagem do usuário: """${text}"""`;
}

/** Normaliza campos vazios ("" -> null) e números inteiros. */
export function cleanNulls(a) {
  const fix = (v) => (v === '' || v === undefined ? null : v);
  const out = {};
  for (const [k, v] of Object.entries(a)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk, fix(vv)]));
    else out[k] = fix(v);
  }
  for (const k of ['installments', 'duration_min', 'interval', 'day_of_month', 'month', 'within_days']) if (typeof out[k] === 'number') out[k] = Math.round(out[k]);
  if (out.changes && typeof out.changes.day_of_month === 'number') out.changes.day_of_month = Math.round(out.changes.day_of_month);
  if (typeof out.installments === 'number' && out.installments < 2) out.installments = null;
  return out;
}

/** Texto bom para ser lido e falado: sem marcação. */
export function plainReply(s, max = 4000) {
  return String(s || '').replace(/\*\*|__|`+/g, '').replace(/^#+\s*/gm, '').replace(/^\s*[-*]\s+/gm, '').replace(/\n{2,}/g, '\n').trim().slice(0, max);
}

/**
 * Valida a resposta da IA. Ações fora do esquema são descartadas (o executor nunca as recebe).
 * Lança erro se não sobrar nada útil.
 */
export function readAnswer(obj) {
  const actions = [];
  let dropped = 0;
  for (const a of Array.isArray(obj?.actions) ? obj.actions : []) {
    try { actions.push(validateAction(cleanNulls(a))); } catch { dropped++; }
  }
  const reply = plainReply(obj?.reply);
  const web_query = typeof obj?.web_query === 'string' && obj.web_query.trim() ? obj.web_query.trim().slice(0, 300) : null;
  if (dropped && !actions.length) throw new Error('A IA não produziu ações válidas.');
  if (!actions.length && !reply && !web_query) throw new Error('A IA não produziu uma resposta.');
  return { actions, reply, web_query };
}

/** Lê o JSON de uma resposta em texto (tolera crases e texto em volta). Sem JSON, o texto inteiro vira a resposta. */
export function parseAnswerText(text) {
  const t = String(text || '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) {
    let obj;
    try { obj = JSON.parse(t.slice(a, b + 1)); } catch { throw new Error('Resposta da IA fora do formato.'); }
    return readAnswer(obj);
  }
  if (a >= 0) throw new Error('Resposta da IA incompleta.');
  return readAnswer({ reply: t, actions: [] });
}

/** Trecho de "reply" já recebido enquanto a resposta ainda está chegando (para mostrar ao vivo). */
export function partialReply(text) {
  const m = /"reply"\s*:\s*"((?:[^"\\]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*)/.exec(String(text || ''));
  if (!m) return '';
  try { return plainReply(JSON.parse(`"${m[1].replace(/[\u0000-\u001f]/g, ' ')}"`)); } catch { return ''; }
}

/** Pedidos em que o interpretador local acerta com segurança: respondem na hora, sem esperar a IA. */
const NEEDS_THINKING = /\b(acha|achas|vale a pena|devo|deveria|sera que|por ?que|como (eu )?(posso|faco|fazer|economiz)|explic\w+|aconselh\w+|conselho|suger\w+|sugest\w+|recomend\w+|dicas?|ideias?|opiniao|planej\w+|plano|economizar|compar\w+|analis\w+|melhor|pior|ajud[ae]\w*|na verdade|ess[ea](?! (?:mes|semana|ano)\b)|isso|aquele|aquela|ultim[oa]|nao era|errei|corrig\w+)\b/;
const SURE = new Set(['create_expense', 'create_income', 'set_balance', 'create_recurrence', 'create_event', 'query_balance', 'query_income', 'query_expenses', 'query_events', 'query_recurrences', 'forecast', 'briefing', 'small_talk', 'create_goal', 'save_goal', 'query_goals', 'query_mail']);
export function isSureLocal(text, actions) {
  const n = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = n.split(/\s+/).filter(Boolean).length;
  if (!actions.length || words > 24 || NEEDS_THINKING.test(n)) return false;
  return actions.every((a) => {
    if (!SURE.has(a.type) || a.missing?.length) return false;
    if (a.type === 'small_talk') {
      if (a.text === 'weather') return words <= 6 && !/\b(amanha|semana|sabado|domingo|segunda|terca|quarta|quinta|sexta|em)\b/.test(n);
      return ['time', 'date', 'thanks', 'bye'].includes(a.text) || String(a.text).startsWith('math:');
    }
    // Uma pergunta não pode virar registro ("será que gasto 200 num tênis?").
    if (/^create_|^set_|^save_/.test(a.type) && /\?\s*$/.test(n)) return false;
    const label = a.description || a.title || a.name || '';
    return label.split(/\s+/).length <= 7;
  });
}
