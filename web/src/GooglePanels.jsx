// E-mails e Google Agenda na tela (só na versão que abre dentro do Claude). Nada é pedido antes de o usuário tocar em Ligar.
import { useState } from 'react';
import { Mail, CalendarDays, Clock, MapPin, ExternalLink, RefreshCw, Link2 } from 'lucide-react';
import { api, relDay, fmtDate } from './api.js';
import { useApp } from './context.js';
import { Group, Row, Sheet, Spinner, Toggle, useToast } from './ui.jsx';
import { IconBadge } from './icons.jsx';
import { jarvisStore } from './jarvisStore.js';
import { useMails, googleAvailable, problem, retry, CONNECTORS_URL } from './claude/google.js';

function useSwitch() {
  const { reloadMe } = useApp();
  const toast = useToast();
  return async (patch) => {
    try { await api.patch('/api/me', { settings: { google: patch } }); await reloadMe(); } catch (err) { toast(err.message, { tone: 'error' }); }
  };
}

/** O que deu errado e o que dá para fazer. */
export function GoogleProblem({ kind, code, note }) {
  const p = problem(code, note);
  return (
    <div className="weather-empty google-problem">
      <p>{p.text}</p>
      {p.link && <a className="btn ghost" href={CONNECTORS_URL} target="_blank" rel="noopener noreferrer"><Link2 size={17} /> Conectar no Claude</a>}
      <button className={p.link ? 'link-btn' : 'btn ghost'} onClick={() => retry(kind)}><RefreshCw size={16} /> {p.action || (p.link ? 'Já conectei' : 'Tentar de novo')}</button>
    </div>
  );
}

const when = (iso, tz) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x) => new Intl.DateTimeFormat('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit' }).format(x);
  return day(d) === day(new Date()) ? new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(d) : day(d);
};

export function MailPanel({ user, tz }) {
  const { on, state, code, note, mails } = useMails();
  const turn = useSwitch();
  const choice = user?.settings?.google?.mail;
  if (!on) {
    if (choice === false || googleAvailable() !== true) return null;
    return (
      <Group className="tone-mail" title="E-mails">
        <div className="weather-empty">
          <p>Veja aqui os e-mails não lidos e peça um resumo falado. Eu só leio: não envio nem apago nada.</p>
          <div className="btn-pair"><button className="btn ghost" onClick={() => turn({ mail: true })}><Mail size={17} /> Ligar e-mails</button><button className="btn ghost quiet" onClick={() => turn({ mail: false })}>Agora não</button></div>
        </div>
      </Group>
    );
  }
  const shown = mails.slice(0, 4);
  return (
    <Group className="tone-mail" title="E-mails" action={mails.length > 0 && <button className="link-btn" onClick={() => jarvisStore.submit?.('Resuma meus e-mails', 'text')}>Resumir</button>}>
      {shown.map((m) => {
        const body = <><div className="row-main"><div className="row-title">{m.from}</div><div className="row-sub">{m.subject}</div></div><div className="row-value">{when(m.date, tz)}</div></>;
        return m.url ? <a key={m.id} className="row tappable" href={m.url} target="_blank" rel="noopener noreferrer">{body}</a> : <div key={m.id} className="row">{body}</div>;
      })}
      {mails.length > shown.length && <div className="more-line">e mais {mails.length - shown.length}{mails.length >= 10 ? ' ou mais' : ''} não lidos</div>}
      {state === 'loading' && !mails.length && <div className="empty-line"><Spinner size={17} /> Buscando seus e-mails</div>}
      {state === 'ok' && !mails.length && <div className="empty-line"><Mail size={17} /> Nada novo na caixa principal.</div>}
      {state === 'error' && <GoogleProblem kind="mail" code={code} note={note} />}
    </Group>
  );
}

/** Convite ou problema do Google Agenda, dentro do quadro de compromissos. */
export function CalendarLink({ user, google }) {
  const turn = useSwitch();
  if (google.on) return google.state === 'error' ? <GoogleProblem kind="calendar" code={google.code} note={google.note} /> : null;
  if (user?.settings?.google?.calendar === false || googleAvailable() !== true) return null;
  return <button className="link-btn google-offer" onClick={() => turn({ calendar: true })}><CalendarDays size={16} /> Ligar Google Agenda</button>;
}

export function GoogleEventSheet({ event: e, onClose }) {
  const { tz } = useApp();
  return (
    <Sheet open onClose={onClose} title="Google Agenda">
      <div className="event-detail">
        <div className="event-hero"><IconBadge name={e.category_icon} color={e.category_color} size={64} /><div><h2>{e.title}</h2><div className="muted">Só leitura. Para mudar, abra no Google.</div></div></div>
        <Group>
          <Row icon={<Clock size={18} />} title={relDay(e.date, tz) + (relDay(e.date, tz).length < 8 ? `, ${fmtDate(e.date, { day: '2-digit', month: 'long' })}` : '')} subtitle={e.time ? `às ${e.time}${e.end ? `, até ${e.end}` : ''}` : 'Dia inteiro'} />
          {e.location && <Row icon={<MapPin size={18} />} title={<span className="wrap">{e.location}</span>} />}
        </Group>
        {e.url && <a className="btn primary big" href={e.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} /> Abrir no Google Agenda</a>}
      </div>
    </Sheet>
  );
}

/** Ajustes: ligar e desligar cada conta. */
export function GoogleSettings({ user }) {
  const turn = useSwitch();
  const [busy, setBusy] = useState(false);
  const g = user?.settings?.google || {};
  const set = async (patch) => { setBusy(true); await turn(patch); setBusy(false); };
  if (googleAvailable() === false) return null;
  return (
    <Group title="Contas do Google" footer="Só leitura. Os textos dos e-mails e convites não são salvos no Jarvis nem chegam à IA que registra seus dados. A conta em si é conectada em claude.ai › Conectores.">
      <Row icon={<IconBadge name="mail" color="#2B63D9" size={30} />} title="E-mails (Gmail)"><Toggle label="E-mails do Gmail" checked={Boolean(g.mail)} onChange={(v) => !busy && set({ mail: v })} /></Row>
      <Row icon={<IconBadge name="calendar" color="#6244CF" size={30} />} title="Google Agenda"><Toggle label="Google Agenda" checked={Boolean(g.calendar)} onChange={(v) => !busy && set({ calendar: v })} /></Row>
    </Group>
  );
}
