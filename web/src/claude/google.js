// Gmail e Google Agenda dentro do Jarvis, pelas contas que o usuário conectou no claude.ai. Somente leitura.
// Substitui server/inbox.js. Nada do que vem do Google é salvo no banco do Jarvis nem vai para a IA que cria ações.
import { useEffect, useSyncExternalStore } from 'react';
import { use, known } from './bridge.js';
import { summarizeMails } from './llm.js';

const MAIL = { server: 'Gmail', tool: 'search_threads', input: { query: 'in:inbox is:unread category:primary newer_than:7d', pageSize: 10, view: 'THREAD_VIEW_SUMMARY' } };
const CAL = { server: 'Google Calendar', tool: 'list_events' };
const MINUTE = 60_000;
const CACHE = { staleTime: MINUTE, gcTime: 6 * 60 * MINUTE };
/** Estes códigos significam que o acesso acabou: os dados saem da tela. */
const DENIED = new Set(['needs_reauth', 'server_not_connected', 'server_not_found', 'selection_required', 'not_in_manifest', 'blocked_by_policy', 'consent_required', 'not_granted', 'capability_disabled', 'capability_removed', 'held_export', 'user_changed', 'self_only']);

// ---------------------------------------------------------------- estado
const feeds = new Map(); // chave → { server, tool, input, state, code, note, data, at, off, uses }
const listeners = new Set();
let snapshot = 0;
const emit = () => { snapshot++; listeners.forEach((fn) => fn()); };
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const useStore = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot);

let settings = {};
/** Liga e desliga conforme as preferências do usuário (chamado quando o perfil carrega ou muda). */
export function configure(google = {}) {
  settings = google || {};
  for (const f of feeds.values()) if (!settings[f.kind]) stop(f);
  for (const f of feeds.values()) if (settings[f.kind] && f.uses && !f.off) start(f);
  emit();
}
/** undefined = ainda verificando; false = esta tela não acessa contas conectadas. */
export const googleAvailable = () => (known('mcp') === undefined ? undefined : Boolean(known('mcp')));

function parseResult(result) {
  if (result?.payload && typeof result.payload === 'object') return result.payload;
  for (const b of result?.content || []) if (b.type === 'text') { try { return JSON.parse(b.text); } catch { /* não é JSON */ } }
  return {};
}

function receive(f, result) {
  Object.assign(f, { state: 'ok', code: null, note: '', data: parseResult(result), at: result?.cache?.storedAt || Date.now() });
  emit();
}
function receiveError(f, err) {
  const code = err?.code || 'upstream_error';
  const denied = DENIED.has(code);
  // Falha passageira: mantém o que já estava na tela.
  Object.assign(f, { state: 'error', code, note: code === 'held_export' ? String(err?.message || '').slice(0, 200) : '', data: denied ? null : f.data });
  emit();
}

async function start(f) {
  if (f.off) return;
  let live = true;
  let unsub = () => {};
  f.off = () => { live = false; unsub(); f.off = null; };
  f.state = f.data ? 'ok' : 'loading';
  emit();
  const mcp = await use('mcp');
  if (!live) return;
  if (!mcp) { receiveError(f, { code: 'capability_disabled' }); return; }
  unsub = mcp.watchTool(f.server, f.tool, f.input, (ev) => { if (live) (ev.type === 'data' ? receive(f, ev.result) : receiveError(f, ev.error)); }, { cache: CACHE, refetchInterval: 5 * MINUTE });
  if (!live) unsub();
}
function stop(f) { f.off?.(); Object.assign(f, { state: 'off', data: null, code: null, at: null }); }

function feed(kind, server, tool, input) {
  const key = `${kind}:${JSON.stringify(input)}`;
  if (!feeds.has(key)) feeds.set(key, { key, kind, server, tool, input, state: 'off', data: null, code: null, note: '', at: null, off: null, uses: 0 });
  return feeds.get(key);
}
const mailFeed = () => feed('mail', MAIL.server, MAIL.tool, MAIL.input);
// Horário local, sem fuso: o Google usa o fuso da própria agenda do usuário.
const calFeed = (start, end) => feed('calendar', CAL.server, CAL.tool, { startTime: `${start}T00:00:00`, endTime: `${end}T23:59:59`, orderBy: 'startTime', pageSize: 250 });

/** Tenta de novo a pedido do usuário. approval_required pede uma chamada direta, que mostra a aprovação do Claude. */
export async function retry(kind) {
  const mcp = await use('mcp');
  for (const f of feeds.values()) {
    if (f.kind !== kind || !f.uses) continue;
    if (f.code === 'approval_required' && mcp) {
      try { receive(f, await mcp.callTool(f.server, f.tool, f.input)); } catch (err) { receiveError(f, err); }
      continue;
    }
    f.off?.();
    f.state = 'loading';
    try { await mcp?.invalidate(f.server); } catch { /* sem cache */ }
    start(f);
  }
}

function useFeed(f, on) {
  useStore();
  useEffect(() => {
    if (!f || !on) return undefined;
    f.uses++;
    start(f);
    return () => { f.uses--; if (!f.uses) f.off?.(); };
  }, [f?.key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return f;
}

// ---------------------------------------------------------------- leitura dos dados
const clean = (v, max) => String(v ?? '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[\u200b-\u200f\u034f\u00ad\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const httpsUrl = (u, host) => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === host ? x.href : null; } catch { return null; } };

export function mailsOf(data) {
  return (Array.isArray(data?.threads) ? data.threads : []).map((t) => {
    const m = t?.messages?.at?.(-1) || {};
    const name = (m.addressDisplayNames || []).find((x) => x?.emailAddress === m.sender)?.displayName;
    return { id: String(t?.id || ''), from: clean(name || m.sender || 'Remetente desconhecido', 60), subject: clean(m.subject || '(sem assunto)', 140), snippet: clean(m.snippet, 220), date: m.date || null, url: httpsUrl(t?.viewUrl || m.viewUrl, 'mail.google.com') };
  }).filter((m) => m.id);
}

/** Compromissos no mesmo formato da agenda do Jarvis. Recusados e cancelados ficam de fora. */
export function eventsOf(data, tz) {
  const local = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  return (Array.isArray(data?.events) ? data.events : []).map((e) => {
    if (e?.status === 'cancelled' || e?.eventType === 'WORKING_LOCATION') return null;
    if ((e?.attendees || []).some((a) => a?.self && a.responseStatus === 'declined')) return null;
    const at = e?.start?.dateTime ? local(e.start.dateTime) : /^\d{4}-\d{2}-\d{2}$/.test(e?.start?.date || '') ? { date: e.start.date, time: null } : null;
    if (!at) return null;
    const end = e?.end?.dateTime ? local(e.end.dateTime)?.time : null;
    const item = { google: true, title: clean(e.summary || 'Compromisso', 120), time: at.time, end, location: clean(e.location, 120), url: httpsUrl(e.htmlLink, 'www.google.com') || httpsUrl(e.htmlLink, 'calendar.google.com'), category_name: 'Google Agenda', category_color: '#2B63D9', category_icon: 'calendar', status: 'scheduled' };
    // Eventos de dia inteiro podem durar vários dias (o fim é o dia seguinte ao último).
    const days = [at.date];
    const until = e?.end?.date;
    while (!at.time && until && days.length < 45) {
      const next = new Date(`${days.at(-1)}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      const iso = next.toISOString().slice(0, 10);
      if (iso >= until) break;
      days.push(iso);
    }
    return days.map((date) => ({ ...item, id: `g-${e.id}-${date}`, date }));
  }).filter(Boolean).flat();
}

const flat = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** Junta as duas agendas em ordem, sem repetir o que está nas duas. */
export function mergeEvents(mine, google) {
  const key = (e) => `${flat(e.title)}|${e.date}|${e.time || ''}`;
  const have = new Set(mine.map(key));
  return [...mine, ...google.filter((e) => !have.has(key(e)))].sort((a, b) => `${a.date}${a.time || ''}`.localeCompare(`${b.date}${b.time || ''}`));
}

// ---------------------------------------------------------------- para as telas
const seen = (on, f) => (!on ? 'off' : f.state === 'off' ? 'loading' : f.state);
export function useMails() {
  useStore();
  const on = Boolean(settings.mail);
  const f = useFeed(mailFeed(), on);
  return { on, state: seen(on, f), code: f.code, note: f.note, at: f.at, mails: on ? mailsOf(f.data) : [] };
}
export function useGoogleEvents(start, end, tz) {
  useStore();
  const on = Boolean(settings.calendar);
  const f = useFeed(calFeed(start, end), on);
  return { on, state: seen(on, f), code: f.code, note: f.note, events: on ? eventsOf(f.data, tz).filter((e) => e.date >= start && e.date <= end) : [] };
}

const PROBLEMS = {
  needs_reauth: { text: 'O Google pediu para você entrar de novo.', link: true },
  server_not_connected: { text: 'Falta conectar esta conta do Google ao seu Claude.', link: true },
  server_not_found: { text: 'Falta conectar esta conta do Google ao seu Claude.', link: true },
  selection_required: { text: 'Você tem mais de uma conta conectada. Escolha qual usar no aviso do Claude.' },
  blocked_by_policy: { text: 'Sua conta do Claude não permite este acesso.' },
  approval_required: { text: 'O Claude precisa que você aprove esta leitura.', action: 'Aprovar' },
};
/** O que dizer e o que oferecer em cada falha. */
export function problem(code, note) {
  if (note) return { text: note };
  if (PROBLEMS[code]) return PROBLEMS[code];
  if (DENIED.has(code)) return { text: 'O acesso não foi permitido nesta página.', action: 'Permitir' };
  return { text: 'O Google não respondeu agora.', action: 'Tentar de novo' };
}
export const CONNECTORS_URL = 'https://claude.ai/customize/connectors';

// ---------------------------------------------------------------- para a conversa e o resumo do dia
const wait = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej({ code: 'upstream_error' }), ms))]);
async function read(kind, f, ms) {
  if (!settings[kind]) return null;
  if (f.state === 'ok' && f.data && Date.now() - f.at < 5 * MINUTE) return f.data;
  const mcp = await wait(use('mcp'), ms);
  if (!mcp) throw { code: 'capability_disabled' };
  return parseResult(await wait(mcp.callTool(f.server, f.tool, f.input, { cache: CACHE }), ms));
}

/** Só espera o que as telas já estão buscando: nunca faz um pedido novo (nem abre uma aprovação) sem o usuário ter pedido. */
async function peek(kind, f, ms) {
  if (!settings[kind]) return null;
  for (const until = Date.now() + ms; f.state !== 'ok' && f.state !== 'error' && Date.now() < until;) await new Promise((r) => setTimeout(r, 100));
  if (!f.data) throw { code: f.code || 'upstream_error' };
  return f.data;
}

const count = (n) => (n >= MAIL.input.pageSize ? `pelo menos ${n} e-mails não lidos` : n === 1 ? '1 e-mail não lido' : `${n} e-mails não lidos`);

export async function mailAnswer(_user, mode) {
  if (!settings.mail) return { type: 'answer', message: 'Seus e-mails ainda não estão ligados. Na tela inicial, toque em Ligar e-mails e permita o acesso.' };
  let mails;
  try { mails = mailsOf(await read('mail', mailFeed(), 60_000)); } catch (err) { return { type: 'error', message: `${problem(err?.code).text} Veja o quadro E-mails na tela inicial.` }; }
  if (!mails.length) return { type: 'answer', message: 'Nenhum e-mail novo na sua caixa principal nesta semana.' };
  const message = `Você tem ${count(mails.length)} desta semana.`;
  if (mode === 'summary') {
    try { return { type: 'answer', message, external: await summarizeMails(mails) }; } catch (err) { if (err?.userMessage) return { type: 'answer', message: `${message} ${err.userMessage}` }; }
  }
  return { type: 'answer', message, external: mails.slice(0, 5).map((m) => `• ${m.from}: ${m.subject}`).join('\n') };
}

const eventLine = (e) => `${e.title}${e.time ? ` às ${e.time}` : ''}`;
const dayLabel = (iso) => new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)).replace('.', '');

export async function calendarText(user, period, text) {
  if (!settings.calendar || !period?.start) return '';
  const last = period.end || period.start;
  try {
    let list = eventsOf(await read('calendar', calFeed(period.start, last), 20_000), user.timezone).filter((e) => e.date >= period.start && e.date <= last);
    const words = flat(text).split(/\W+/).filter((w) => w.length > 2);
    const found = words.length ? list.filter((e) => words.some((w) => flat(e.title).includes(w))) : list;
    if (found.length) list = found;
    if (!list.length) return 'No Google Agenda, nada nesse período.';
    const many = last !== period.start;
    return `No Google Agenda:\n${list.slice(0, 10).map((e) => `• ${eventLine(e)}${many ? `, ${dayLabel(e.date)}` : ''}`).join('\n')}`;
  } catch { return 'Não consegui ver o Google Agenda agora.'; }
}

/** Período que a tela inicial mostra; o resumo do dia lê o mesmo pedido. */
export function homeRange(tz) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const end = new Date(`${today}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 14);
  return { today, end: end.toISOString().slice(0, 10) };
}

/** Compromissos do Google hoje e quantos e-mails novos: espera pouco, para não atrasar o resumo. asked = o usuário pediu na conversa. */
export async function briefingExtra(user, { asked = false } = {}) {
  const { today, end } = homeRange(user.timezone);
  const look = asked ? read : peek;
  const now = new Intl.DateTimeFormat('pt-BR', { timeZone: user.timezone, hour: '2-digit', minute: '2-digit' }).format(new Date());
  const [cal, mail] = await Promise.allSettled([look('calendar', calFeed(today, end), 5000), look('mail', mailFeed(), 5000)]);
  const parts = [];
  const events = cal.status === 'fulfilled' && cal.value ? eventsOf(cal.value, user.timezone).filter((e) => e.date === today && (!e.time || e.time >= now)) : [];
  if (cal.status === 'rejected') parts.push('Não consegui ver o Google Agenda agora.');
  if (events.length) parts.push(`No Google Agenda, hoje: ${events.slice(0, 4).map(eventLine).join(', ')}.`);
  const mails = mail.status === 'fulfilled' && mail.value ? mailsOf(mail.value).length : 0;
  if (mails) parts.push(`Você tem ${count(mails)}.`);
  return parts.join(' ');
}
