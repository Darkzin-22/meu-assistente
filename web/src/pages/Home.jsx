import { useEffect, useRef, useState } from 'react';
import {
  CalendarDays, Clock, Landmark, Plus, Bell, Camera, MapPin, Sun, Moon, CloudSun, Cloud, CloudFog, CloudDrizzle,
  CloudRain, CloudSnow, CloudLightning, Droplets, Wind, Trash2, Sparkles, LocateFixed,
} from 'lucide-react';
import { api, brl, relDay, cap } from '../api.js';
import { useApp } from '../context.js';
import { Group, Row, Empty, Spinner, Sheet, Field, useAsync, useToast } from '../ui.jsx';
import { IconBadge } from '../icons.jsx';
import { Progress } from '../charts.jsx';
import { IncomeSheet, BalanceSheet } from '../forms.jsx';
import { JarvisExchange } from '../VoiceDock.jsx';
import { useJarvis, jarvisStore } from '../jarvisStore.js';
import Orb from '../Orb.jsx';
import { getWeather, findCity, currentPosition } from '../weatherClient.js';

const WEATHER_ICON = { clear: Sun, partly: CloudSun, cloudy: Cloud, fog: CloudFog, drizzle: CloudDrizzle, rain: CloudRain, snow: CloudSnow, storm: CloudLightning };

export default function Home() {
  const { version, user, tz, setTab, refresh } = useApp();
  const { data, loading, error } = useAsync(() => api.get('/api/dashboard'), [version]);
  const [sheet, setSheet] = useState(null);
  if (!data && loading) return <div className="splash inline"><Spinner /></div>;
  if (!data) return <Empty title="Não foi possível carregar" text={error?.message} />;
  const first = (user?.name || '').split(' ')[0];

  return (
    <div className="page hud-home">
      <HudHeader user={user} first={first} tz={tz} />
      <Telemetry data={data} tz={tz} />
      {data._offline && <div className="banner warn">Sem conexão — exibindo os últimos dados salvos.</div>}

      <div className="hud-grid">
        <div className="hud-col hud-left">
          <WeatherPanel user={user} />
          <FinancePanel data={data} setTab={setTab} onSheet={setSheet} />
        </div>

        <div className="hud-col hud-center">
          <Reactor tz={tz} />
          <ConsolePanel first={first} />
        </div>

        <div className="hud-col hud-right">
          <AgendaPanel events={data.upcoming_events} tz={tz} setTab={setTab} />
          <AlertsPanel data={data} tz={tz} refresh={refresh} />
        </div>
      </div>

      {sheet === 'income' && <IncomeSheet open onClose={() => setSheet(null)} />}
      {sheet === 'balance' && <BalanceSheet open onClose={() => setSheet(null)} accounts={data.cashflow?.balance.accounts} />}
    </div>
  );
}

// ---------------------------------------------------------------- Cabeçalho com foto
async function resizePhoto(file, max = 320) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const side = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = Math.min(max, side);
  // recorte quadrado central
  c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

function HudHeader({ user, first, tz }) {
  const { reloadMe } = useApp();
  const toast = useToast();
  const fileRef = useRef(null);
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()));
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  async function onPhoto(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const avatar = await resizePhoto(f);
      await api.patch('/api/me', { settings: { avatar } });
      await reloadMe();
      toast('Foto atualizada.', { tone: 'ok' });
    } catch (err) { toast(err.message, { tone: 'error' }); }
    e.target.value = '';
  }
  return (
    <div className="hud-header">
      <button className="hud-avatar" onClick={() => fileRef.current?.click()} aria-label="Trocar foto">
        {user?.settings?.avatar ? <img src={user.settings.avatar} alt="" /> : <Camera size={22} />}
        <span className="hud-avatar-ring" />
      </button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPhoto} />
      <div className="hud-header-text">
        <h1 className="large-title">{greet}{first ? `, ${first}` : ''}</h1>
        <div className="hud-sub"><span className="hud-dot" /> Sistemas online · {user?.settings?.avatar ? 'Perfil verificado' : 'Toque no círculo para adicionar sua foto'}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Telemetria (dados reais)
function Telemetry({ data, tz }) {
  const { caps } = useApp();
  const [now, setNow] = useState(new Date());
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { clearInterval(t); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const evToday = data.upcoming_events.filter((e) => e.date === today).length;
  const alerts = data.pending_charges.length + data.stats.budgets.filter((b) => b.pct >= 1).length;
  const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now);
  return (
    <div className="hud-telemetry">
      <span>Sys <b className={online ? 'tm-ok' : 'tm-warn'}>{online ? 'online' : 'offline'}</b></span>
      <span>IA <b>{caps?.engine === 'claude' ? 'claude' : 'local'}</b></span>
      <span>Agenda hoje <b>{evToday}</b></span>
      <span>Alertas <b className={alerts ? 'tm-warn' : ''}>{alerts}</b></span>
      <span className="tm-clock">{clock}</span>
    </div>
  );
}

// ---------------------------------------------------------------- Esfera do Jarvis + hora
function Reactor({ tz }) {
  const [now, setNow] = useState(new Date());
  const [state, setState] = useState('idle');
  const [size, setSize] = useState(() => (window.innerWidth >= 980 ? 380 : Math.min(330, Math.round(window.innerWidth * 0.84))));
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    const onResize = () => setSize(window.innerWidth >= 980 ? 380 : Math.min(330, Math.round(window.innerWidth * 0.84)));
    const onListen = (e) => setState(e.detail ? 'listening' : 'idle');
    const onSpeak = (e) => setState(e.detail ? 'speaking' : 'idle');
    const onThink = (e) => setState((s) => (e.detail ? 'thinking' : s === 'thinking' ? 'idle' : s));
    window.addEventListener('resize', onResize);
    window.addEventListener('jarvis:listening', onListen);
    window.addEventListener('jarvis:speaking', onSpeak);
    window.addEventListener('jarvis:thinking', onThink);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('jarvis:listening', onListen);
      window.removeEventListener('jarvis:speaking', onSpeak);
      window.removeEventListener('jarvis:thinking', onThink);
    };
  }, []);
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(now);
  const date = cap(new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'long', day: '2-digit', month: 'long' }).format(now));
  const label = { listening: 'Ouvindo…', speaking: 'Falando…', thinking: 'Processando…', idle: 'Online' }[state];
  return (
    <div className="reactor-wrap">
      <Orb size={size} />
      <div className="orb-clock">
        <span className={`orb-state orb-state-${state}`}>● {label}</span>
        <span className="orb-time">{time}</span>
        <span className="orb-date">{date}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Console de conversa
function ConsolePanel({ first }) {
  const { current, history } = useJarvis();
  const chips = ['Bom dia, Jarvis', 'Qual é meu saldo?', 'Quais compromissos tenho hoje?', 'Quanto gastei este mês?'];
  return (
    <section className="hud-panel console group">
      <div className="hud-panel-title"><Sparkles size={14} /> Jarvis <span className="hud-tag">assistente</span>
        {(current || history.length > 0) && <button className="link-btn small-link" onClick={() => jarvisStore.clear()}><Trash2 size={12} /> Limpar</button>}
      </div>
      {history.length > 0 && (
        <div className="console-history">
          {history.slice(-4).map((h) => (
            <div key={h.id} className="console-line">
              <div className="cl-you">› {h.transcript}</div>
              {h.reply && <div className="cl-jarvis">{h.reply}</div>}
            </div>
          ))}
        </div>
      )}
      {current ? <JarvisExchange ex={current} /> : (
        <div className="console-welcome">
          <p>Olá{first ? `, ${first}` : ''}. Estou à disposição. Segure o microfone ou escreva: posso anotar gastos e faturas, marcar compromissos e responder suas perguntas.</p>
        </div>
      )}
      <div className="console-chips">
        {chips.map((c) => <button key={c} className="chip" onClick={() => jarvisStore.submit?.(c, 'text')}>{c}</button>)}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Clima
function WeatherPanel({ user }) {
  const loc = user?.settings?.weather;
  const [w, setW] = useState(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    let alive = true;
    setErr('');
    if (loc) getWeather(loc).then((d) => alive && setW(d)).catch(() => alive && setErr('Clima indisponível agora.'));
    return () => { alive = false; };
  }, [loc?.lat, loc?.lon]); // eslint-disable-line react-hooks/exhaustive-deps
  const Ico = w ? (w.kind === 'clear' && !w.isDay ? Moon : WEATHER_ICON[w.kind] || Cloud) : Cloud;
  return (
    <section className="hud-panel weather group">
      <div className="hud-panel-title"><MapPin size={14} /> Ambiente <span className="hud-tag">{loc ? loc.name : 'sem local'}</span>
        <button className="link-btn small-link" onClick={() => setEdit(true)}>{loc ? 'Trocar' : 'Definir'}</button>
      </div>
      {!loc ? (
        <button className="btn ghost" onClick={() => setEdit(true)}><LocateFixed size={16} /> Definir cidade para o clima</button>
      ) : !w ? (
        <div className="muted small">{err || <Spinner size={16} />}</div>
      ) : (
        <div className="weather-body">
          <Ico size={46} className="weather-icon" />
          <div>
            <div className="weather-temp">{Math.round(w.temp)}°C</div>
            <div className="weather-desc">{cap(w.desc)}</div>
          </div>
          <div className="weather-meta">
            {w.max !== null && <span>↑ {Math.round(w.max)}° ↓ {Math.round(w.min)}°</span>}
            <span><Droplets size={12} /> {w.humidity}%{w.rain !== null ? ` · chuva ${w.rain}%` : ''}</span>
            <span><Wind size={12} /> {Math.round(w.wind)} km/h</span>
          </div>
        </div>
      )}
      {edit && <CitySheet onClose={() => setEdit(false)} />}
    </section>
  );
}

function CitySheet({ onClose }) {
  const { reloadMe } = useApp();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(loc) {
    await api.patch('/api/me', { settings: { weather: loc } });
    await reloadMe();
    toast(`Clima de ${loc.name} ativado.`, { tone: 'ok' });
    onClose();
  }
  async function search(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const loc = await findCity(q.trim());
      if (!loc) toast('Cidade não encontrada.', { tone: 'warn' }); else await save(loc);
    } catch (err) { toast(err.message, { tone: 'error' }); } finally { setBusy(false); }
  }
  async function useGps() {
    setBusy(true);
    try { await save(await currentPosition()); } catch (err) { toast(err.message, { tone: 'warn' }); } finally { setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title="Local do clima">
      <form className="form" onSubmit={search}>
        <Field label="Cidade"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: São Paulo" autoFocus required /></Field>
        <button className="btn primary big" disabled={busy}>{busy ? <Spinner size={18} /> : 'Buscar e salvar'}</button>
        <button type="button" className="btn ghost big" disabled={busy} onClick={useGps}><LocateFixed size={16} /> Usar minha localização</button>
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Finanças (gastos + saldo + rendimento)
function FinancePanel({ data, setTab, onSheet }) {
  const s = data.stats;
  const cf = data.cashflow;
  const { tz } = useApp();
  const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date());
  return (
    <section className="hud-panel group finance-panel">
      <div className="hud-panel-title"><Landmark size={14} /> Finanças <span className="hud-tag">{monthName}</span>
        <button className="link-btn small-link" onClick={() => setTab('financas')}>Detalhes</button>
      </div>
      <div className="hero-card" onClick={() => setTab('financas')}>
        <div className="hero-label">Gasto em {monthName}</div>
        <div className="hero-value">{brl(s.totals.month_cents)}</div>
        <div className="hero-sub">Previsão de fechamento: <strong>{brl(s.forecast.month_close_cents)}</strong></div>
        <div className="hero-chips">
          <div><span>Hoje</span><strong>{brl(s.totals.today_cents)}</strong></div>
          <div><span>Semana</span><strong>{brl(s.totals.week_cents)}</strong></div>
          <div><span>Ano</span><strong>{brl(s.totals.year_cents)}</strong></div>
        </div>
      </div>
      {cf && (
        <div className="finance-block">
          <div className="finance-sub">Saldo e rendimento</div>
          <div className="mini-stats">
            <div><span>Saldo estimado</span><strong>{cf.balance.estimated_cents === null ? '—' : brl(cf.balance.estimated_cents)}</strong></div>
            <div><span>Entradas</span><strong className="pos">{brl(cf.month.income_cents)}</strong></div>
            <div><span>Sobra</span><strong className={cf.month.net_cents < 0 ? 'neg' : ''}>{brl(cf.month.net_cents)}</strong></div>
          </div>
          <div className="row-actions pad-row">
            <button className="btn small ghost" onClick={() => onSheet('balance')}><Landmark size={14} /> {cf.balance.accounts.length ? 'Atualizar saldo' : 'Informar saldo'}</button>
            <button className="btn small ghost" onClick={() => onSheet('income')}><Plus size={14} /> Nova entrada</button>
          </div>
        </div>
      )}
      <div className="finance-block">
        <div className="finance-sub">Últimos gastos</div>
        {data.recent_expenses.length ? data.recent_expenses.slice(0, 5).map((e) => (
          <div key={e.id} className="finance-line">
            <IconBadge name={e.category_icon} color={e.category_color} size={26} />
            <span className="fl-desc">{e.description}<small>{relDay(e.date, tz)} · {e.category_name || ''}</small></span>
            <span className="fl-val">{brl(e.amount_cents)}</span>
          </div>
        )) : <div className="muted small">Nenhum gasto ainda. Diga: "gastei 20 reais no almoço".</div>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Agenda
function AgendaPanel({ events, tz, setTab }) {
  return (
    <Group title="Agenda" action={<button className="link-btn" onClick={() => setTab('agenda')}>Ver tudo</button>}>
      {events.length ? events.map((e) => (
        <Row key={e.id} icon={<IconBadge name={e.icon || e.category_icon} color={e.category_color} image={e.image} size={34} />} title={e.title}
          subtitle={<><Clock size={12} /> {relDay(e.date, tz)}{e.time ? ` · ${e.time}` : ' · dia inteiro'}</>}
          onClick={() => { history.replaceState(null, '', `?tab=agenda&event=${e.id}`); setTab('agenda'); }} />
      )) : <Empty icon={<CalendarDays size={28} />} title="Agenda livre" text='Diga: "Marque dentista sexta às 15h".' />}
    </Group>
  );
}

// ---------------------------------------------------------------- Mensagens e alertas
function AlertsPanel({ data, tz, refresh }) {
  const toast = useToast();
  const over = data.stats.budgets.filter((b) => b.pct >= 0.8);
  const soon = data.upcoming_charges.filter((o) => o.status !== 'pending').slice(0, 4);
  async function confirmCharge(ch) {
    try { await api.post(`/api/charges/${ch.id}/confirm`); toast(`${ch.name} confirmado.`, { tone: 'ok' }); refresh(); } catch (err) { toast(err.message, { tone: 'error' }); }
  }
  const empty = !data.pending_charges.length && !over.length && !soon.length;
  return (
    <Group title="Mensagens e alertas">
      {data.pending_charges.slice(0, 5).map((ch) => (
        <Row key={`p${ch.id}`} icon={<IconBadge name="bell" color="#FF4D6D" size={32} />} title={ch.name} subtitle={`${ch.direction === 'income' ? 'A receber' : 'Venceu'} ${relDay(ch.due_date, tz).toLowerCase()} · ${brl(ch.amount_cents)}`}>
          <button className="btn small primary" onClick={() => confirmCharge(ch)}>{ch.direction === 'income' ? 'Recebi' : 'Paguei'}</button>
        </Row>
      ))}
      {over.map((b) => (
        <div key={`b${b.category_id}`} className="budget-row">
          <div className="budget-top"><span><Bell size={13} /> Orçamento de {b.name}</span><span className={b.pct >= 1 ? 'neg' : 'warn-text'}>{brl(b.spent_cents)} / {brl(b.budget_cents)}</span></div>
          <Progress value={b.pct} />
        </div>
      ))}
      {soon.map((o) => (
        <Row key={`s${o.recurrence_id}-${o.due_date}`} icon={<IconBadge name={o.category_icon || 'repeat'} color={o.category_color || '#7C5CFF'} size={32} />} title={o.name}
          subtitle={`${o.direction === 'income' ? 'Recebimento' : 'Vence'} ${relDay(o.due_date, tz).toLowerCase()}`} value={brl(o.amount_cents)} />
      ))}
      {empty && <Empty icon={<Bell size={26} />} title="Nenhum alerta" text="Contas a vencer, recebimentos e orçamento aparecem aqui." />}
    </Group>
  );
}
