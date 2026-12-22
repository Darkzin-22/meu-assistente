import { useState } from 'react';
import { Plus, Trash2, Pencil, Target, Undo2 } from 'lucide-react';
import { api, brl, uid, toCents, centsToInput, fmtDate, todayISO } from './api.js';
import { useApp } from './context.js';
import { Group, Sheet, Field, Row, Spinner, useAsync, useToast, useConfirm } from './ui.jsx';
import { Progress } from './charts.jsx';

const TONE = { done: 'var(--green)', ontrack: 'var(--green)', open: 'var(--blue)', behind: 'var(--orange)', late: 'var(--red)' };
const TEXT = { behind: 'warn-text', late: 'neg' };

/** Metas de economia na tela de Finanças. */
export function GoalsGroup({ openId }) {
  const { version } = useApp();
  const { data } = useAsync(() => api.get('/api/goals'), [version]);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(openId || null);
  const list = data?.goals || [];
  const goal = list.find((g) => g.id === open);
  return (
    <Group className="goals" title="Metas de economia" action={<button className="link-btn" onClick={() => setCreating(true)}><Plus size={16} /> Nova meta</button>}>
      {list.map((g) => (
        <button key={g.id} className="goal" onClick={() => setOpen(g.id)}>
          <span className="goal-top"><strong>{g.name}</strong><span>{brl(g.saved_cents)} <small>de {brl(g.target_cents)}</small></span></span>
          <Progress value={g.pct} tone={TONE[g.state]} />
          <span className={`goal-note ${TEXT[g.state] || ''}`}>{g.pace_text}{g.deadline && g.state !== 'done' && g.state !== 'late' ? ` Prazo: ${fmtDate(g.deadline, { day: '2-digit', month: 'short', year: 'numeric' })}.` : ''}</span>
        </button>
      ))}
      {data && !list.length && <div className="empty-line"><Target size={18} /> Diga “quero juntar 5 mil até dezembro para a viagem”.</div>}
      {creating && <GoalForm onClose={() => setCreating(false)} />}
      {goal && <GoalSheet goal={goal} onClose={() => setOpen(null)} />}
    </Group>
  );
}

function GoalForm({ goal, onClose }) {
  const { refresh, tz } = useApp();
  const toast = useToast();
  const [f, setF] = useState({ name: goal?.name || '', target: goal ? centsToInput(goal.target_cents) : '', deadline: goal?.deadline || '', saved: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    if (!toCents(f.target)) return toast('Informe quanto você quer juntar.', { tone: 'warn' });
    setBusy(true);
    try {
      if (goal) await api.patch(`/api/goals/${goal.id}`, { name: f.name, target: f.target, deadline: f.deadline });
      else await api.post('/api/goals', f);
      toast(goal ? 'Meta atualizada.' : 'Meta criada.', { tone: 'ok' });
      refresh();
      onClose();
    } catch (err) { toast(err.message, { tone: 'error' }); } finally { setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title={goal ? 'Editar meta' : 'Nova meta'}>
      <form className="form" onSubmit={save}>
        <div className="amount-input"><span>R$</span><input inputMode="decimal" placeholder="0,00" value={f.target} onChange={set('target')} autoFocus={!goal} required aria-label="Quanto você quer juntar" /></div>
        <Field label="Para quê"><input value={f.name} onChange={set('name')} placeholder="Ex.: Viagem, Moto, Reserva" maxLength={60} required /></Field>
        <Field label="Até quando" hint="Com um prazo, eu aviso se você está no caminho."><input type="date" value={f.deadline} min={todayISO(tz)} onChange={set('deadline')} /></Field>
        {!goal && <Field label="Já tenho guardado"><input inputMode="decimal" placeholder="0,00" value={f.saved} onChange={set('saved')} /></Field>}
        <button className="btn primary big" disabled={busy}>{busy ? <Spinner size={18} /> : 'Salvar'}</button>
      </form>
    </Sheet>
  );
}

function GoalSheet({ goal: g, onClose }) {
  const { refresh, version } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [amount, setAmount] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data } = useAsync(() => api.get(`/api/goals/${g.id}/moves`), [version, g.id]);
  async function run(fn, msg) {
    setBusy(true);
    try { await fn(); if (msg) toast(msg, { tone: 'ok' }); refresh(); return true; } catch (err) { toast(err.message, { tone: 'error' }); return false; } finally { setBusy(false); }
  }
  async function move(withdraw) {
    const cents = toCents(amount);
    if (!cents || cents < 0) return toast('Informe um valor.', { tone: 'warn' });
    if (await run(() => api.post(`/api/goals/${g.id}/moves`, { amount, withdraw, client_id: uid() }), withdraw ? `${brl(cents)} retirados.` : `${brl(cents)} guardados.`)) setAmount('');
  }
  async function remove() {
    if (await confirm(`Excluir a meta "${g.name}"? O dinheiro guardado não muda, só o acompanhamento.`, { confirmLabel: 'Excluir' }) && await run(() => api.del(`/api/goals/${g.id}`))) {
      toast('Meta excluída.', { action: { label: 'Desfazer', onClick: () => run(() => api.post(`/api/goals/${g.id}/restore`), 'Meta recuperada.') }, duration: 7000 });
      onClose();
    }
  }
  if (editing) return <GoalForm goal={g} onClose={() => setEditing(false)} />;
  return (
    <Sheet open onClose={onClose} title={g.name}>
      <div className="form">
        <div className="goal-hero">
          <strong>{brl(g.saved_cents)}</strong><span className="muted">de {brl(g.target_cents)}</span>
          <Progress value={g.pct} tone={TONE[g.state]} />
          <p className={TEXT[g.state] || 'muted'}>{g.pace_text}</p>
        </div>
        <form className="form" onSubmit={(e) => { e.preventDefault(); move(false); }}>
          <Field label="Valor" hint="Guardar aqui não conta como gasto nem muda o seu saldo."><input inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <div className="grid2">
            <button type="button" className="btn ghost" disabled={busy || !g.saved_cents} onClick={() => move(true)}>Retirar</button>
            <button className="btn primary" disabled={busy}>Guardar</button>
          </div>
        </form>
        {data?.moves?.length > 0 && (
          <div className="group-body">
            {data.moves.slice(0, 12).map((m) => (
              <Row key={m.id} title={m.amount_cents > 0 ? 'Guardado' : 'Retirado'} subtitle={fmtDate(m.date, { day: '2-digit', month: 'long' })} value={brl(Math.abs(m.amount_cents))} valueTone={m.amount_cents > 0 ? 'pos' : ''}>
                <button className="icon-btn" disabled={busy} aria-label="Desfazer este lançamento" onClick={() => run(() => api.del(`/api/goals/${g.id}/moves/${m.id}`), 'Desfeito.')}><Undo2 size={17} /></button>
              </Row>
            ))}
          </div>
        )}
        <div className="grid2">
          <button className="btn ghost" onClick={() => setEditing(true)}><Pencil size={16} /> Editar</button>
          <button className="btn danger-ghost" disabled={busy} onClick={remove}><Trash2 size={16} /> Excluir</button>
        </div>
      </div>
    </Sheet>
  );
}
