import { useEffect, useRef, useState } from 'react';
import {
  CalendarDays, Clock, Bell, Camera, MapPin, Sun, Moon, CloudSun, Cloud, CloudFog, CloudDrizzle,
  CloudRain, CloudSnow, CloudLightning, Droplets, Wind, LocateFixed, RefreshCw, CalendarPlus, ReceiptText, Wallet, MessageCircle, Volume2, Square, X,
} from 'lucide-react';
import { api, brl, relDay, cap } from '../api.js';
import { useApp } from '../context.js';
import { Group, Row, Empty, Spinner, Sheet, Field, useAsync, useToast } from '../ui.jsx';
import { IconBadge } from '../icons.jsx';
import { Progress } from '../charts.jsx';
import { JarvisExchange } from '../VoiceDock.jsx';
import { useJarvis, jarvisStore } from '../jarvisStore.js';
import Orb from '../Orb.jsx';
import { ttsSupported, voiceSettings, stopSpeaking } from '../speech.js';
import { useBrief, maybeBrief, sayBrief, closeBrief } from '../brief.js';
import { MailPanel, CalendarProblem, GoogleEventSheet } from '../GooglePanels.jsx';
import { useGoogleEvents, mergeEvents, homeRange } from '../claude/google.js';
import { getWeather, findCity, currentPosition, refreshWeather, WEATHER_ON_DEMAND } from '../weatherClient.js';

const WEATHER_ICON = { clear: Sun, partly: CloudSun, cloudy: Cloud, fog: CloudFog, drizzle: CloudDrizzle, rain: CloudRain, snow: CloudSnow, storm: CloudLightning };

export default function Home() {
  const { version, user, tz, setTab, refresh } = useApp();
  const { data, loading, error } = useAsync(() => api.get('/api/dashboard'), [version]);
  const ready = Boolean(data) && !data?._offline;
  useEffect(() => { if (ready) maybeBrief(user, tz); }, [ready, user, tz, version]);
  if (!data && loading) return <div className="splash inline"><Spinner /></div>;
  if (!data) return <Empty title="Não foi possível carregar" text={error?.message} />;
  const first = (user?.name || '').split(' ')[0];

  return (
    <div className="page home">
      <div className="stage">
        <Hello user={user} first={first} tz={tz} />
        {data._offline && <div className="banner warn">Sem conexão. Mostrando os últimos dados salvos.</div>}
        <Presence tz={tz} />
        <DayBrief />
        <Conversation />
      </div>

      <aside className="brief" aria-label="Hoje">
        <WeatherPanel user={user} />
        <AgendaPanel events={data.upcoming_events} tz={tz} setTab={setTab} />
        <MailPanel user={user} tz={tz} />
        <AlertsPanel data={data} tz={tz} refresh={refresh} setTab={setTab} />
      </aside>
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

function Hello({ user, first, tz }) {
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
    <div className="hello">
      <button className="avatar" onClick={() => fileRef.current?.click()} aria-label={user?.settings?.avatar ? 'Trocar foto' : 'Adicionar sua foto'}>
        {user?.settings?.avatar ? <img src={user.settings.avatar} alt="" /> : <Camera size={22} />}
      </button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPhoto} />
      <div className="hello-text">
        <h1 className="large-title">{greet}{first ? `, ${first}` : ''}</h1>
        <p>{cap(new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()))}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Esfera do Jarvis + hora
const STATE_LABEL = { listening: 'Ouvindo', speaking: 'Falando', thinking: 'Pensando' };
/** Grande quando está em repouso; menor quando há conversa, para a resposta caber na primeira tela. */
function orbSize(talking) {
  const w = window.innerWidth, h = window.innerHeight;
  if (w >= 980) return Math.round(Math.max(200, Math.min(talking ? 260 : 430, h * (talking ? 0.29 : 0.47))));
  return Math.round(talking ? Math.min(212, w * 0.5) : Math.min(350, w * 0.8, h * 0.41));
}
function Presence({ tz }) {
  const { current } = useJarvis();
  const brief = useBrief();
  const talking = Boolean(current || brief);
  const [now, setNow] = useState(new Date());
  const [state, setState] = useState('idle');
  const [size, setSize] = useState(() => orbSize(talking));
  const [hint, setHint] = useState(() => { try { return !localStorage.getItem('assist.tapped'); } catch { return false; } });
  // Tocar no Jarvis: se ele está falando, silencia; senão, começa a ouvir (ou envia o que ouviu).
  const tap = () => {
    if (state === 'speaking') { stopSpeaking(); return; }
    try { localStorage.setItem('assist.tapped', '1'); } catch { /* sem armazenamento */ }
    setHint(false);
    jarvisStore.talk?.();
  };
  useEffect(() => {
    const fit = () => setSize(orbSize(talking));
    fit();
    let w = window.innerWidth;
    // No iPhone, a barra do Safari muda a altura ao rolar: só recalcula quando a largura muda.
    const onResize = () => { if (window.innerWidth !== w || w >= 980) { w = window.innerWidth; fit(); } };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [talking]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    const onListen = (e) => setState(e.detail ? 'listening' : 'idle');
    const onSpeak = (e) => setState(e.detail ? 'speaking' : 'idle');
    const onThink = (e) => setState((s) => (e.detail ? 'thinking' : s === 'thinking' ? 'idle' : s));
    window.addEventListener('jarvis:listening', onListen);
    window.addEventListener('jarvis:speaking', onSpeak);
    window.addEventListener('jarvis:thinking', onThink);
    return () => {
      clearInterval(t);
      window.removeEventListener('jarvis:listening', onListen);
      window.removeEventListener('jarvis:speaking', onSpeak);
      window.removeEventListener('jarvis:thinking', onThink);
    };
  }, []);
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(now);
  return (
    <div className={`reactor-wrap ${talking ? 'talking' : ''}`}>
      <button className="orb-btn" onClick={tap} aria-label={state === 'speaking' ? 'Parar de falar' : state === 'listening' ? 'Parar e enviar' : 'Falar com o Jarvis'}><Orb size={size} /></button>
      <div className={`orb-label orb-label-${state}`} aria-live="polite">{STATE_LABEL[state] || <time>{time}</time>}</div>
      {hint && !talking && state === 'idle' && <p className="orb-hint">Toque em mim e fale</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Resumo do dia
function DayBrief() {
  const brief = useBrief();
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    const on = (e) => setSpeaking(!!e.detail);
    window.addEventListener('jarvis:speaking', on);
    return () => window.removeEventListener('jarvis:speaking', on);
  }, []);
  if (!brief) return null;
  return (
    <section className="day-brief" aria-label="Resumo de hoje">
      <div className="day-brief-head">
        <h2>Resumo de hoje</h2>
        {ttsSupported() && voiceSettings().enabled && (speaking
          ? <button className="link-btn" onClick={stopSpeaking}><Square size={14} /> Parar</button>
          : <button className="link-btn" onClick={sayBrief}><Volume2 size={16} /> Ouvir</button>)}
        <button className="icon-btn" aria-label="Fechar resumo" onClick={() => closeBrief()}><X size={19} /></button>
      </div>
      <p>{brief.message}</p>
      {brief.external && <p>{brief.external}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- Conversa
const STARTERS = [
  { icon: MessageCircle, text: 'Como está o meu dia?' },
  { icon: Wallet, text: 'Quanto gastei este mês?' },
  { icon: ReceiptText, text: 'Gastei 45 reais no almoço', fill: true },
  { icon: CalendarPlus, text: 'Marque dentista sexta às 15h', fill: true },
];
function Conversation() {
  const { current, history } = useJarvis();
  const ref = useRef(null);
  // Mantém a conversa à vista: acima do campo de texto e abaixo do topo.
  useEffect(() => {
    const el = ref.current;
    if (!el || !current) return;
    const r = el.getBoundingClientRect();
    const dock = document.querySelector('.dock')?.getBoundingClientRect().top ?? window.innerHeight;
    if (r.bottom <= dock - 8 && r.top >= 56) return;
    const by = Math.min(r.top - 64, r.bottom - dock + 20);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: by, behavior: calm || current.partial ? 'auto' : 'smooth' });
  }, [current?.id, current?.loading, current?.partial]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!current && !history.length) {
    return (
      <div className="starters">
        {STARTERS.map(({ icon: I, text, fill }) => (
          <button key={text} className="starter" onClick={() => (fill ? jarvisStore.fill?.(text) : jarvisStore.submit?.(text, 'text'))}><I size={18} /> {text}</button>
        ))}
      </div>
    );
  }
  return (
    <section className="console" aria-label="Conversa com o Jarvis">
      {history.slice(-6).map((h) => (
        <div key={h.id} className="turn">
          <p className="turn-you">{h.transcript}</p>
          {h.reply && <p className="turn-jarvis">{h.reply}</p>}
        </div>
      ))}
      {current && <div ref={ref}><JarvisExchange ex={current} /></div>}
      <button className="link-btn console-clear" onClick={() => jarvisStore.clear()}>Começar outra conversa</button>
    </section>
  );
}

// ---------------------------------------------------------------- Clima
function WeatherPanel({ user }) {
  const loc = user?.settings?.weather;
  const [w, setW] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => {
      setErr('');
      if (loc) getWeather(loc).then((d) => alive && setW(d)).catch(() => alive && setErr('Clima indisponível agora.'));
    };
    load();
    window.addEventListener('assist:weather', load);
    return () => { alive = false; window.removeEventListener('assist:weather', load); };
  }, [loc?.name, loc?.lat, loc?.lon]); // eslint-disable-line react-hooks/exhaustive-deps
  async function ask() {
    setBusy(true);
    setErr('');
    try { setW(await refreshWeather(loc)); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  const Ico = w ? (w.kind === 'clear' && !w.isDay ? Moon : WEATHER_ICON[w.kind] || Cloud) : Cloud;
  const has = (v) => v !== null && v !== undefined;
  return (
    <Group className="tone-weather weather" title="Clima" action={loc && <button className="link-btn" onClick={() => setEdit(true)}><MapPin size={15} /> {loc.name.split(',')[0]}</button>}>
      {!loc ? (
        <div className="weather-empty"><p>Escolha sua cidade para ver a temperatura e a previsão de chuva.</p><button className="btn ghost" onClick={() => setEdit(true)}><MapPin size={17} /> Escolher cidade</button></div>
      ) : !w ? (
        <div className="weather-empty">
          {err ? <p>{err}</p> : WEATHER_ON_DEMAND && !busy ? <p>Pesquiso o tempo agora quando você pedir.</p> : null}
          {WEATHER_ON_DEMAND ? <button className="btn ghost" disabled={busy} onClick={ask}>{busy ? <Spinner size={17} /> : <RefreshCw size={17} />} {busy ? 'Pesquisando' : 'Ver o tempo agora'}</button> : !err && <Spinner size={18} />}
        </div>
      ) : (
        <div className="weather-body">
          <Ico size={44} strokeWidth={1.6} className="weather-icon" />
          <div className="weather-main">
            <div className="weather-temp">{Math.round(w.temp)}°</div>
            <div className="weather-desc">{cap(w.desc)}{has(w.max) && has(w.min) ? <><br />{Math.round(w.min)}° a {Math.round(w.max)}°</> : ''}</div>
          </div>
          <div className="weather-meta">
            {has(w.rain) && <span><CloudRain size={15} /> {w.rain}% de chuva</span>}
            {has(w.humidity) && <span><Droplets size={15} /> {w.humidity}%</span>}
            {has(w.wind) && <span><Wind size={15} /> {Math.round(w.wind)} km/h</span>}
          </div>
        </div>
      )}
      {edit && <CitySheet onClose={() => setEdit(false)} />}
    </Group>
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
    <Sheet open onClose={onClose} title="Cidade do clima">
      <form className="form" onSubmit={search}>
        <Field label="Cidade"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: São Paulo" autoFocus required /></Field>
        <button className="btn primary big" disabled={busy}>{busy ? <Spinner size={18} /> : 'Salvar cidade'}</button>
        {WEATHER_ON_DEMAND
          ? <p className="muted small">O Jarvis pesquisa o tempo desta cidade usando a IA do seu plano, só quando você pedir.</p>
          : <button type="button" className="btn ghost big" disabled={busy} onClick={useGps}><LocateFixed size={17} /> Usar minha localização</button>}
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Agenda
function AgendaPanel({ events, tz, setTab }) {
  const { today, end } = homeRange(tz);
  const google = useGoogleEvents(today, end, tz);
  const [open, setOpen] = useState(null);
  const now = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date());
  const list = mergeEvents(events, google.events.filter((e) => e.date > today || !e.time || (e.end || e.time) >= now)).slice(0, 6);
  return (
    <Group className="tone-agenda" title="Próximos compromissos" action={<button className="link-btn" onClick={() => setTab('agenda')}>Ver agenda</button>}>
      {list.length ? list.map((e) => (
        <Row key={e.id} icon={<IconBadge name={e.icon || e.category_icon} color={e.category_color} image={e.image} size={34} />} title={e.title}
          subtitle={<><Clock size={14} /> {relDay(e.date, tz)}{e.time ? ` · ${e.time}` : ' · dia inteiro'}</>}
          onClick={() => (e.google ? setOpen(e) : setTab('agenda', { event: e.id }))} />
      )) : <Empty icon={<CalendarDays size={28} />} title="Agenda livre" text='Diga "marque dentista sexta às 15h" e eu anoto.' />}
      <CalendarProblem google={google} />
      {open && <GoogleEventSheet event={open} onClose={() => setOpen(null)} />}
    </Group>
  );
}

// ---------------------------------------------------------------- Mensagens e alertas
function AlertsPanel({ data, tz, refresh, setTab }) {
  const toast = useToast();
  const over = data.stats.budgets.filter((b) => b.pct >= 0.8);
  const goals = (data.goals || []).filter((g) => g.state === 'behind' || g.state === 'late').slice(0, 3);
  const soon = data.upcoming_charges.filter((o) => o.status !== 'pending').slice(0, 4);
  async function confirmCharge(ch) {
    try { await api.post(`/api/charges/${ch.id}/confirm`); toast(`${ch.name} confirmado.`, { tone: 'ok' }); refresh(); } catch (err) { toast(err.message, { tone: 'error' }); }
  }
  const empty = !data.pending_charges.length && !over.length && !soon.length && !goals.length;
  return (
    <Group className="tone-alert" title="Contas e avisos">
      {data.pending_charges.slice(0, 5).map((ch) => (
        <Row key={`p${ch.id}`} icon={<IconBadge name="bell" color="#FF4D6D" size={32} />} title={ch.name} subtitle={`${ch.direction === 'income' ? 'A receber' : 'Venceu'} ${relDay(ch.due_date, tz).toLowerCase()} · ${brl(ch.amount_cents)}`}>
          <button className="btn small primary" onClick={() => confirmCharge(ch)}>{ch.direction === 'income' ? 'Recebi' : 'Paguei'}</button>
        </Row>
      ))}
      {over.map((b) => (
        <div key={`b${b.category_id}`} className="budget-row">
          <div className="budget-top"><span>Orçamento de {b.name}</span><span className={b.pct >= 1 ? 'neg' : 'warn-text'}>{brl(b.spent_cents)} / {brl(b.budget_cents)}</span></div>
          <Progress value={b.pct} />
        </div>
      ))}
      {goals.map((g) => (
        <Row key={`g${g.id}`} icon={<IconBadge name="target" color="#0B8A5A" size={32} />} title={`Meta ${g.name}`} subtitle={<span className="wrap">{g.pace_text}</span>} onClick={() => setTab('financas', { goal: g.id })} />
      ))}
      {soon.map((o) => (
        <Row key={`s${o.recurrence_id}-${o.due_date}`} icon={<IconBadge name={o.category_icon || 'repeat'} color={o.category_color || '#7C5CFF'} size={32} />} title={o.name}
          subtitle={`${o.direction === 'income' ? 'Recebimento' : 'Vence'} ${relDay(o.due_date, tz).toLowerCase()}`} value={brl(o.amount_cents)} />
      ))}
      {empty && <div className="empty-line"><Bell size={17} /> Nada vencendo por enquanto.</div>}
    </Group>
  );
}
