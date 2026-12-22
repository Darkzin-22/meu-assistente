import { useEffect, useState } from 'react';
import { Bell, Moon, Sun, Smartphone, Sparkles, Mic, Tag, CalendarDays, Download, Upload, History, Shield, LogOut, Trash2, Plus, Copy, RotateCcw, Share, SquarePlus } from 'lucide-react';
import { api, urlB64ToUint8Array, brl, centsToInput, relDay, IS_LOCAL } from '../api.js';
import { useApp } from '../context.js';
import { Group, Row, Toggle, Segmented, Sheet, Field, Spinner, Empty, ColorPicker, useAsync, useToast, useConfirm } from '../ui.jsx';
import { IconBadge, Icon, ICON_KEYS } from '../icons.jsx';
import { voiceSettings, saveVoiceSettings, portugueseVoices, onVoicesReady, speak, ttsSupported, claudeVoiceOn, CLAUDE_VOICES } from '../speech.js';
import { IN_CLAUDE } from '../claude/bridge.js';
import { GoogleSettings } from '../GooglePanels.jsx';

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export default function SettingsPage() {
  const { user, caps, reloadMe, refresh, onLogout } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [sheet, setSheet] = useState(null);
  const s = user.settings;

  async function save(patch, msg = 'Salvo.') {
    try { await api.patch('/api/me', patch); await reloadMe(); refresh(); toast(msg, { tone: 'ok' }); } catch (err) { toast(err.message, { tone: 'error' }); }
  }

  return (
    <div className="page settings">
      <h1 className="large-title">Ajustes</h1>

      {IN_CLAUDE ? <ClaudeGroup s={s} caps={caps} save={save} /> : IS_LOCAL ? <LocalRemindersGroup /> : <NotificationsGroup />}

      {!IS_LOCAL && <JarvisGroup />}

      {IN_CLAUDE && <GoogleSettings user={user} />}

      <VoiceGroup />
      <Group title="Resumo do dia" footer="Na primeira vez que você abre o app no dia, eu conto como está a sua agenda, as contas e as metas.">
        <Row icon={<IconBadge name="calendar" color="#0097B8" size={30} />} title="Contar o meu dia ao abrir">
          <Toggle label="Contar o meu dia ao abrir" checked={s.daily_brief !== false} onChange={(v) => save({ settings: { daily_brief: v } })} />
        </Row>
      </Group>
      <MemoriesGroup />

      <Group title="Aparência">
        <div className="card-pad">
          <Segmented value={s.theme || 'dark'} onChange={(v) => save({ settings: { theme: v } }, 'Tema alterado.')} options={[{ value: 'dark', label: 'Escuro' }, { value: 'light', label: 'Claro' }, { value: 'system', label: 'Automático' }]} />
        </div>
      </Group>

      <Group title="Lembretes dos compromissos" footer={IS_LOCAL ? 'Os alarmes vão junto quando você toca em Adicionar ao Calendário no compromisso.' : "Cada compromisso recebe estes avisos. Alterações reprogramam os lembretes futuros."}>
        <Row icon={<IconBadge name="bell" color="#FF9F0A" size={30} />} title="Configurar lembretes" subtitle={describeRules(s.reminders_effective)} onClick={() => setSheet('reminders')} />
        {!IS_LOCAL && <Row icon={<IconBadge name="money" color="#30D158" size={30} />} title="Avisar cobranças no dia do vencimento">
          <Toggle checked={s.charge_notifications !== false} onChange={(v) => save({ settings: { charge_notifications: v } })} />
        </Row>}
      </Group>

      {IS_LOCAL ? (
        <Group title="Comandos por voz" footer={IN_CLAUDE ? 'No iPhone, toque no campo de texto e use o microfone do teclado para ditar.' : 'O ditado do teclado também funciona no campo de texto.'}>
          <Row icon={<span className="icon-badge" style={{ background: '#0A84FF', width: 30, height: 30 }}><Mic size={16} color="#fff" /></span>} title="Enviar assim que eu terminar de falar" subtitle="Desligado: mostra o texto para revisar antes">
            <Toggle checked={s.voice_auto_send !== false} onChange={(v) => save({ settings: { voice_auto_send: v } })} />
          </Row>
        </Group>
      ) : (
        <Group title="Voz e inteligência" footer={caps?.claude ? `IA disponível: ${caps.model}. O modo local funciona sem internet e sem custo.` : 'IA (Claude) não configurada no servidor — usando o interpretador local, gratuito.'}>
        <Row icon={<IconBadge name="sparkles" color="#5E5CE6" size={30} />} title="Interpretação de comandos" value={caps?.engine === 'claude' ? 'IA (Claude)' : 'Local'} />
        <div className="card-pad">
          <Segmented value={s.ai_mode || 'auto'} onChange={(v) => save({ settings: { ai_mode: v } })} options={[{ value: 'auto', label: 'Automático' }, { value: 'claude', label: 'IA' }, { value: 'local', label: 'Local' }]} />
        </div>
        <Row icon={<IconBadge name="bell" color="#FF375F" size={30} />} title="Transcrição de voz" value={caps?.transcription ? 'Servidor (Whisper)' : 'Do aparelho'} />
        <Row icon={<span className="icon-badge" style={{ background: '#0A84FF', width: 30, height: 30 }}><Mic size={16} color="#fff" /></span>} title="Executar comando de voz direto" subtitle="Desligado: mostra a transcrição para revisar antes">
          <Toggle checked={s.voice_auto_send !== false} onChange={(v) => save({ settings: { voice_auto_send: v } })} />
        </Row>
      </Group>
      )}

      <Group title="Organização">
        <Row icon={<span className="icon-badge" style={{ background: '#FF9F0A', width: 30, height: 30 }}><Tag size={16} color="#fff" /></span>} title="Categorias e orçamentos" onClick={() => setSheet('categories')} />
        <Row icon={<span className="icon-badge" style={{ background: '#8E8E93', width: 30, height: 30 }}><Smartphone size={16} color="#fff" /></span>} title="Fuso horário" value={user.timezone.replace('_', ' ')} onClick={() => setSheet('tz')} />
      </Group>

      {!IS_LOCAL && <Group title="Calendário do iPhone" footer="Assine este endereço no app Calendário (Ajustes › Calendário › Contas › Adicionar conta › Outra › Calendário assinado) para ver seus compromissos lá também.">
        <Row icon={<span className="icon-badge" style={{ background: '#FF453A', width: 30, height: 30 }}><CalendarDays size={16} color="#fff" /></span>} title="Copiar link do calendário" onClick={async () => {
          const url = `webcal://${location.host}/api/feed/${user.feed_token}.ics`;
          try { await navigator.clipboard.writeText(url); toast('Link copiado.', { tone: 'ok' }); } catch { toast(`Copie o link: ${url}`, { duration: 20000 }); }
        }} />
      </Group>}

      <Group title="Dados e privacidade" footer={IN_CLAUDE ? 'Seus dados ficam guardados na sua conta do Claude, só você tem acesso, e aparecem em todos os seus aparelhos.' : IS_LOCAL ? 'Seus dados ficam guardados só neste aparelho. Baixe um backup de vez em quando: se o app for apagado da Tela de Início, os dados vão junto.' : undefined}>
        {!IS_LOCAL && <a className="row tappable" href="/api/export/expenses.xlsx"><div className="row-icon"><span className="icon-badge" style={{ background: '#30D158', width: 30, height: 30 }}><Download size={16} color="#fff" /></span></div><div className="row-main"><div className="row-title">Exportar despesas (Excel)</div></div></a>}
        <Row icon={<span className="icon-badge" style={{ background: '#66D4CF', width: 30, height: 30 }}><Download size={16} color="#fff" /></span>} title={'Exportar despesas (CSV)'} onClick={() => api.download('/api/export/expenses.csv').catch((e) => toast(e.message, { tone: 'error' }))} />
        <Row icon={<span className="icon-badge" style={{ background: '#0A84FF', width: 30, height: 30 }}><Shield size={16} color="#fff" /></span>} title="Baixar backup completo" subtitle={IN_CLAUDE || !IS_LOCAL ? 'Despesas, assinaturas, agenda e categorias' : 'Serve também para levar seus dados à versão do Claude'} onClick={() => api.download('/api/backup').catch((e) => toast(e.message, { tone: 'error' }))} />
        <Row icon={<span className="icon-badge" style={{ background: '#5E5CE6', width: 30, height: 30 }}><Upload size={16} color="#fff" /></span>} title="Restaurar backup" subtitle={IN_CLAUDE ? 'Traga os dados que você já tinha no app antigo' : undefined} onClick={() => setSheet('restore')} />
        <Row icon={<span className="icon-badge" style={{ background: '#8E8E93', width: 30, height: 30 }}><Trash2 size={16} color="#fff" /></span>} title="Compromissos excluídos" onClick={() => setSheet('evtrash')} />
        <Row icon={<span className="icon-badge" style={{ background: '#AC8E68', width: 30, height: 30 }}><History size={16} color="#fff" /></span>} title="Histórico de alterações" onClick={() => setSheet('audit')} />
      </Group>

      {IS_LOCAL ? (
        <Group title="Você">
          <Row title="Seu nome" value={user.name} onClick={() => setSheet('name')} />
        </Group>
      ) : (
      <Group title="Conta" footer={user.email}>
        <Row title="Alterar senha" onClick={() => setSheet('password')} />
        <Row title={<span className="neg"><LogOut size={15} /> Sair</span>} onClick={async () => { if (await confirm('Sair desta conta neste aparelho?', { confirmLabel: 'Sair' })) { await api.post('/api/auth/logout'); onLogout(); } }} />
      </Group>
      )}
      {!IN_CLAUDE && <AudioDiagnostics />}
      <p className="muted small center">Jarvis 2.0</p>

      {sheet === 'reminders' && <RemindersSheet onClose={() => setSheet(null)} rules={s.reminders_effective} custom={!!s.reminders} onSave={(r) => save({ settings: { reminders: r } }, 'Lembretes atualizados e reprogramados.')} />}
      {sheet === 'categories' && <CategoriesSheet onClose={() => setSheet(null)} />}
      {sheet === 'tz' && <TzSheet onClose={() => setSheet(null)} value={user.timezone} onSave={(tz) => { save({ timezone: tz }, 'Fuso horário alterado. Lembretes reprogramados.'); setSheet(null); }} />}
      {sheet === 'restore' && <RestoreSheet onClose={() => setSheet(null)} />}
      {sheet === 'evtrash' && <EventTrash onClose={() => setSheet(null)} />}
      {sheet === 'audit' && <AuditSheet onClose={() => setSheet(null)} />}
      {sheet === 'password' && <PasswordSheet onClose={() => setSheet(null)} />}
      {sheet === 'name' && <NameSheet value={user.name} onClose={() => setSheet(null)} onSave={(name) => { save({ name }, 'Nome atualizado.'); setSheet(null); }} />}
    </div>
  );
}

function describeRules(rules = []) {
  return rules.filter((r) => r.enabled !== false).map((r) => (r.type === 'days' ? `${r.days}d antes às ${r.time}` : r.minutes >= 60 && r.minutes % 60 === 0 ? `${r.minutes / 60}h antes` : `${r.minutes} min antes`)).join(' · ') || 'Nenhum';
}

function NameSheet({ value, onSave, onClose }) {
  const [n, setN] = useState(value || '');
  return (
    <Sheet open onClose={onClose} title="Seu nome">
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (n.trim()) onSave(n.trim()); }}>
        <Field label="Como o Jarvis deve chamar você"><input value={n} onChange={(e) => setN(e.target.value)} maxLength={60} autoFocus required /></Field>
        <button className="btn primary big">Salvar</button>
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Inteligência (dentro do Claude)
function ClaudeGroup({ s, caps, save }) {
  return (
    <Group title="Inteligência" footer={caps?.claude ? 'A IA usa o seu plano do Claude, sem chave e sem custo extra. Comandos simples são resolvidos na hora, sem gastar do plano.' : 'A IA não está liberada nesta página. Recarregue e toque em Permitir quando o Claude perguntar. Enquanto isso, o modo básico registra gastos e compromissos.'}>
      <Row icon={<IconBadge name="sparkles" color="#0097B8" size={30} />} title="Conversa com IA" value={!caps?.claude ? 'Indisponível' : s.ai_mode === 'local' ? 'Desligada' : 'Ligada'} />
      <div className="card-pad">
        <Segmented value={s.ai_mode || 'auto'} onChange={(v) => save({ settings: { ai_mode: v } })} options={[{ value: 'auto', label: 'Automática' }, { value: 'claude', label: 'Sempre IA' }, { value: 'local', label: 'Básico' }]} />
      </div>
    </Group>
  );
}

// ---------------------------------------------------------------- O que o Jarvis sabe sobre você
function MemoriesGroup() {
  const { version, refresh } = useApp();
  const toast = useToast();
  const { data } = useAsync(() => api.get('/api/memories', { cache: false }), [version]);
  const list = data?.memories || [];
  async function remove(m) {
    try { await api.del(`/api/memories/${m.id}`); toast('Esquecido.', { tone: 'ok' }); refresh(); } catch (err) { toast(err.message, { tone: 'error' }); }
  }
  return (
    <Group title="O que o Jarvis lembra de você" footer='Para ensinar algo, diga "guarde que meu aniversário é 12 de maio".'>
      {list.length ? list.map((m) => (
        <Row key={m.id} title={<span className="wrap">{m.text}</span>}>
          <button className="icon-btn" aria-label={`Esquecer: ${m.text}`} onClick={() => remove(m)}><Trash2 size={18} /></button>
        </Row>
      )) : <div className="empty-line">{data ? 'Nada guardado ainda.' : <Spinner size={17} />}</div>}
    </Group>
  );
}

// ---------------------------------------------------------------- Diagnóstico de áudio
function AudioDiagnostics() {
  const [log, setLog] = useState([]);
  const [running, setRunning] = useState(false);
  const add = (msg) => setLog((l) => [...l.slice(-40), `${new Date().toLocaleTimeString('pt-BR')}  ${msg}`]);
  const SRc = window.SpeechRecognition || window.webkitSpeechRecognition;
  const info = [
    `Reconhecimento de voz: ${SRc ? (window.SpeechRecognition ? 'SpeechRecognition' : 'webkitSpeechRecognition') : 'NÃO disponível'}`,
    `Gravação (MediaRecorder): ${typeof MediaRecorder !== 'undefined' ? 'sim' : 'não'}`,
    `Microfone (getUserMedia): ${navigator.mediaDevices?.getUserMedia ? 'sim' : 'não'}`,
    `Voz (speechSynthesis): ${'speechSynthesis' in window ? `sim, ${speechSynthesis.getVoices().length} vozes (${speechSynthesis.getVoices().filter((v) => /^pt/i.test(v.lang)).length} em português)` : 'não'}`,
    `Instalado na Tela de Início: ${window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone ? 'sim' : 'não'}`,
    `Aparelho: ${navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 120)}`,
  ];
  function testMic() {
    if (!SRc) { add('ERRO: reconhecimento de voz não disponível neste navegador'); return; }
    setRunning(true);
    setLog([]);
    const rec = new SRc();
    rec.lang = 'pt-BR'; rec.interimResults = true; rec.continuous = true;
    for (const ev of ['start', 'audiostart', 'soundstart', 'speechstart', 'speechend', 'soundend', 'audioend', 'nomatch']) rec.addEventListener(ev, () => add(`evento: ${ev}`));
    rec.onresult = (e) => {
      const parts = [];
      for (let i = 0; i < e.results.length; i++) parts.push(`[${i}${e.results[i].isFinal ? ' final' : ''}] "${e.results[i][0].transcript}"`);
      add(`resultado: ${parts.join(' ')}`);
    };
    rec.onerror = (e) => add(`ERRO: ${e.error}${e.message ? ` — ${e.message}` : ''}`);
    rec.onend = () => { add('evento: end (reconhecimento encerrado)'); setRunning(false); };
    try { rec.start(); add('Fale uma frase de teste agora (ex.: "gastei vinte reais no almoço"). O teste para sozinho em 8 segundos.'); } catch (err) { add(`ERRO ao iniciar: ${err.message}`); setRunning(false); return; }
    setTimeout(() => { try { rec.stop(); } catch { /* já parou */ } }, 8000);
  }
  function testVoice() {
    if (!('speechSynthesis' in window)) { add('ERRO: voz não disponível'); return; }
    add('voz: pedido enviado (mesmo caminho do Jarvis)');
    speak('Teste de voz do Jarvis. Se você está me ouvindo, está tudo certo.', {
      force: true,
      hooks: { onstart: (name) => add(`voz: começou (${name})`), onend: () => add('voz: terminou'), onerror: (e) => add(`voz ERRO: ${e}`) },
    });
    setTimeout(() => add(`voz: estado — falando=${speechSynthesis.speaking} pendente=${speechSynthesis.pending} pausada=${speechSynthesis.paused}`), 1500);
  }
  return (
    <Group title="Diagnóstico de áudio" footer="Se o áudio não estiver funcionando direito, faça os dois testes e envie um print desta tela para o suporte.">
      <div className="card-pad form">
        <div className="diag-info">{info.map((l) => <div key={l}>{l}</div>)}</div>
        <div className="grid2">
          <button className="btn ghost" disabled={running} onClick={testMic}>{running ? 'Ouvindo…' : 'Testar microfone'}</button>
          <button className="btn ghost" onClick={testVoice}>Testar voz</button>
        </div>
        {log.length > 0 && <pre className="diag-log">{log.join('\n')}</pre>}
      </div>
    </Group>
  );
}

// ---------------------------------------------------------------- Voz do Jarvis
function VoiceGroup() {
  const [v, setV] = useState(voiceSettings());
  const [voices, setVoices] = useState([]);
  useEffect(() => onVoicesReady(() => setVoices(portugueseVoices())), []);
  const set = (patch) => { const nv = { ...v, ...patch }; setV(nv); saveVoiceSettings(nv); };
  if (!ttsSupported()) return null;
  const claude = claudeVoiceOn();
  return (
    <Group title="Voz do Jarvis" footer={claude ? undefined : 'No iPhone, dá para baixar vozes mais naturais em Ajustes › Acessibilidade › Conteúdo Falado › Vozes › Português (Brasil).'}>
      <Row icon={<IconBadge name="sparkles" color="#0097B8" size={30} />} title="Responder em voz alta">
        <Toggle checked={v.enabled} onChange={(enabled) => set({ enabled })} />
      </Row>
      <div className="card-pad form">
        <Field label="Voz">
          {claude ? (
            <select value={v.claudeVoice} onChange={(e) => set({ claudeVoice: e.target.value })}>
              {CLAUDE_VOICES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          ) : (
            <select value={v.voiceURI} onChange={(e) => set({ voiceURI: e.target.value })}>
              <option value="">Automática (masculina, se houver)</option>
              {voices.map((x) => <option key={x.voiceURI} value={x.voiceURI}>{x.name} ({x.lang})</option>)}
            </select>
          )}
        </Field>
        <div className={claude ? '' : 'grid2'}>
          {!claude && <Field label={`Tom: ${Number(v.pitch).toFixed(2)}`}><input type="range" min="0.5" max="1.3" step="0.05" value={v.pitch} onChange={(e) => set({ pitch: Number(e.target.value) })} /></Field>}
          <Field label={`Velocidade: ${Number(v.rate).toFixed(2)}`}><input type="range" min="0.7" max="1.4" step="0.05" value={v.rate} onChange={(e) => set({ rate: Number(e.target.value) })} /></Field>
        </div>
        <button className="btn ghost" onClick={() => speak('Às suas ordens. Todos os sistemas estão operando normalmente.', { force: true })}>Testar voz</button>
      </div>
    </Group>
  );
}

// ---------------------------------------------------------------- Jarvis (Siri)
const JARVIS_GUIDE = 'https://github.com/Darkzin-22/meu-assistente/blob/main/docs/JARVIS.md';
function JarvisGroup() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, reload } = useAsync(() => api.get('/api/jarvis/status', { cache: false }), []);
  const [token, setToken] = useState(null);
  async function generate() {
    if (data?.active && !(await confirm('Gerar uma nova chave? O atalho atual da Siri vai parar de funcionar até você colar a nova chave nele.', { confirmLabel: 'Gerar nova', danger: false }))) return;
    try { setToken((await api.post('/api/jarvis/token')).token); reload(); } catch (err) { toast(err.message, { tone: 'error' }); }
  }
  async function copy(text, label) {
    try { await navigator.clipboard.writeText(text); toast(`${label} copiado.`, { tone: 'ok' }); } catch { toast('Não consegui copiar. Toque e segure no texto para copiar.', { tone: 'warn', duration: 6000 }); }
  }
  return (
    <Group title="Jarvis — assistente pela Siri" footer='Diga "E aí Siri, Jarvis" e fale normalmente, sem abrir o app. Perguntas gerais são respondidas pela IA da Apple.'>
      <Row icon={<IconBadge name="sparkles" color="linear-gradient(135deg,#3A8DFF,#B05CFF)" size={30} />} title={data?.active ? 'Chave ativa' : 'Ainda não configurado'} subtitle={data?.last_used_at ? `Último uso: ${new Date(data.last_used_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : undefined}>
        <button className="btn small primary" onClick={generate}>{data?.active ? 'Nova chave' : 'Gerar chave'}</button>
      </Row>
      <Row title="Como criar o atalho na Siri" onClick={() => window.open(JARVIS_GUIDE, '_blank', 'noopener')} />
      {data?.active && <Row title={<span className="neg">Desativar Jarvis</span>} onClick={async () => { if (await confirm('Desativar o Jarvis? O atalho da Siri deixa de funcionar.', { confirmLabel: 'Desativar' })) { await api.del('/api/jarvis/token'); reload(); } }} />}
      <Sheet open={!!token} onClose={() => setToken(null)} title="Chave do Jarvis">
        <div className="form">
          <p>Cole estes dois valores no atalho "Jarvis" (veja o passo a passo). <strong>A chave só aparece agora</strong>; se perder, gere outra.</p>
          <Field label="Endereço"><div className="copy-row"><code>{data?.url}</code><button className="btn small ghost" onClick={() => copy(data?.url, 'Endereço')}>Copiar</button></div></Field>
          <Field label="Chave"><div className="copy-row"><code>{token}</code><button className="btn small ghost" onClick={() => copy(`Bearer ${token}`, 'Chave')}>Copiar</button></div></Field>
          <p className="muted small">O botão Copiar da chave já inclui a palavra "Bearer" na frente, como o atalho precisa.</p>
          <button className="btn primary big" onClick={() => window.open(JARVIS_GUIDE, '_blank', 'noopener')}>Ver passo a passo do atalho</button>
        </div>
      </Sheet>
    </Group>
  );
}

// ---------------------------------------------------------------- Lembretes pelo Calendário (versão local)
function LocalRemindersGroup() {
  return (
    <Group title="Como os lembretes funcionam">
      <div className="install-hint">
        <p>Para os avisos tocarem <strong>mesmo com o app fechado</strong>, cada compromisso é enviado ao <strong>Calendário do iPhone</strong> com os alarmes configurados (5 dias, 1 dia, 2 horas e 10 minutos antes).</p>
        <ol>
          <li>Ao criar um compromisso, toque em <strong>Adicionar ao Calendário</strong>.</li>
          <li>Na tela do iPhone, toque em <strong>Adicionar</strong>.</li>
        </ol>
        <p className="muted small">Se remarcar ou desmarcar um compromisso, faça o mesmo no app Calendário. Para instalar o app: Safari › <Share size={14} /> Compartilhar › <SquarePlus size={14} /> Adicionar à Tela de Início.</p>
      </div>
    </Group>
  );
}

// ---------------------------------------------------------------- Notificações
function NotificationsGroup() {
  const toast = useToast();
  const { caps } = useApp();
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [perm, setPerm] = useState(supported ? Notification.permission : 'unsupported');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = useAsync(() => api.get('/api/push/status', { cache: false }), [subscribed]);

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((s) => setSubscribed(!!s)).catch(() => {});
  }, [supported]);

  async function enable() {
    setBusy(true);
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== 'granted') { toast('Permissão negada. Ative em Ajustes › Notificações › Assistente.', { tone: 'warn', duration: 6000 }); return; }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(caps.vapidPublicKey) });
      await api.post('/api/push/subscribe', { subscription: sub.toJSON() });
      setSubscribed(true);
      toast('Notificações ativadas neste aparelho.', { tone: 'ok' });
    } catch (err) {
      toast(`Não foi possível ativar: ${err.message}`, { tone: 'error', duration: 6000 });
    } finally { setBusy(false); }
  }
  async function test() {
    try { const r = await api.post('/api/push/test'); toast(r.sent ? 'Notificação de teste enviada. Ela deve chegar em alguns segundos.' : `Falhou: ${r.errors?.join(', ')}`, { tone: r.sent ? 'ok' : 'error' }); status.reload(); } catch (err) { toast(err.message, { tone: 'error' }); }
  }

  const needsInstall = isIOS && !isStandalone;
  return (
    <Group title="Notificações" footer={needsInstall ? null : 'Os lembretes são enviados pelo servidor e chegam mesmo com o app fechado.'}>
      {needsInstall ? (
        <div className="install-hint">
          <p><strong>No iPhone, as notificações só funcionam com o app instalado na Tela de Início</strong> (iOS 16.4 ou superior).</p>
          <ol>
            <li>Toque em <Share size={15} /> <strong>Compartilhar</strong> no Safari.</li>
            <li>Escolha <SquarePlus size={15} /> <strong>Adicionar à Tela de Início</strong>.</li>
            <li>Abra o app pelo ícone e volte aqui para ativar.</li>
          </ol>
        </div>
      ) : !supported ? (
        <Row icon={<IconBadge name="bell" color="#8E8E93" size={30} />} title="Notificações indisponíveis neste navegador" subtitle="No iPhone, use o Safari (iOS 16.4+) e instale na Tela de Início." />
      ) : (
        <>
          <Row icon={<IconBadge name="bell" color={subscribed && perm === 'granted' ? '#30D158' : '#FF453A'} size={30} />} title={subscribed && perm === 'granted' ? 'Ativadas neste aparelho' : perm === 'denied' ? 'Bloqueadas nos ajustes do aparelho' : 'Desativadas'}>
            {!(subscribed && perm === 'granted') && perm !== 'denied' && <button className="btn small primary" disabled={busy} onClick={enable}>{busy ? <Spinner size={14} /> : 'Ativar'}</button>}
            {subscribed && perm === 'granted' && <button className="btn small ghost" onClick={test}>Testar</button>}
          </Row>
          {status.data && <Row title="Aparelhos inscritos" value={status.data.devices.length} />}
          {status.data?.pending?.length > 0 && <Row title="Próximo lembrete" subtitle={status.data.pending[0].title} value={new Date(status.data.pending[0].fire_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} />}
        </>
      )}
    </Group>
  );
}

// ---------------------------------------------------------------- Lembretes
function RemindersSheet({ rules, custom, onSave, onClose }) {
  const [list, setList] = useState(() => rules.map((r) => ({ ...r })));
  const upd = (i, k, v) => setList((l) => l.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <Sheet open onClose={onClose} title="Lembretes" tall>
      <div className="form">
        {list.map((r, i) => (
          <div key={i} className="rule">
            <div className="rule-top">
              <select value={r.type} onChange={(e) => upd(i, 'type', e.target.value)}>
                <option value="days">Dias antes, em horário fixo</option>
                <option value="minutes">Tempo antes do horário</option>
              </select>
              <Toggle checked={r.enabled !== false} onChange={(v) => upd(i, 'enabled', v)} />
              <button className="icon-btn" onClick={() => setList(list.filter((_, j) => j !== i))} aria-label="Remover"><Trash2 size={18} /></button>
            </div>
            {r.type === 'days' ? (
              <div className="grid2">
                <Field label="Dias antes"><input type="number" min="0" max="60" value={r.days ?? 1} onChange={(e) => upd(i, 'days', Number(e.target.value))} /></Field>
                <Field label="Horário"><input type="time" value={r.time || '10:00'} onChange={(e) => upd(i, 'time', e.target.value)} /></Field>
              </div>
            ) : (
              <Field label="Minutos antes"><input type="number" min="1" max="10080" value={r.minutes ?? 60} onChange={(e) => upd(i, 'minutes', Number(e.target.value))} /></Field>
            )}
          </div>
        ))}
        {list.length < 10 && <button className="btn ghost big" onClick={() => setList([...list, { kind: `r${Date.now() % 100000}`, type: 'minutes', minutes: 30, enabled: true }])}><Plus size={16} /> Adicionar lembrete</button>}
        <button className="btn primary big" onClick={() => { onSave(list); onClose(); }}>Salvar</button>
        {custom && <button className="btn ghost big" onClick={() => { onSave(null); onClose(); }}><RotateCcw size={16} /> Restaurar padrão (5 dias, 1 dia, 2h, 10 min)</button>}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Categorias
function CategoriesSheet({ onClose }) {
  const { categories, reloadMe, refresh } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [kind, setKind] = useState('expense');
  const [edit, setEdit] = useState(null);
  async function save(c) {
    try {
      if (c.id) await api.patch(`/api/categories/${c.id}`, { name: c.name, icon: c.icon, color: c.color, budget: c.budget });
      else await api.post('/api/categories', { kind, name: c.name, icon: c.icon, color: c.color, budget: c.budget });
      await reloadMe(); refresh(); setEdit(null); toast('Categoria salva.', { tone: 'ok' });
    } catch (err) { toast(err.message, { tone: 'error' }); }
  }
  async function remove(c) {
    if (!(await confirm(`Excluir "${c.name}"? Os registros serão movidos para ${kind === 'expense' ? '"Outros"' : '"Tarefa pessoal"'}.`, { confirmLabel: 'Excluir' }))) return;
    try { await api.del(`/api/categories/${c.id}`); await reloadMe(); refresh(); setEdit(null); } catch (err) { toast(err.message, { tone: 'error' }); }
  }
  return (
    <Sheet open onClose={onClose} title="Categorias" tall>
      {edit ? (
        <div className="form">
          <div className="center"><IconBadge name={edit.icon} color={edit.color} size={64} /></div>
          <Field label="Nome"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></Field>
          <Field label="Cor"><ColorPicker value={edit.color} onChange={(c) => setEdit({ ...edit, color: c })} /></Field>
          <Field label="Ícone"><div className="icon-grid">{ICON_KEYS.map((k) => <button type="button" key={k} className={edit.icon === k ? 'active' : ''} style={edit.icon === k ? { background: edit.color } : undefined} onClick={() => setEdit({ ...edit, icon: k })}><Icon name={k} size={18} /></button>)}</div></Field>
          {kind === 'expense' && <Field label="Orçamento mensal (R$)" hint="Você recebe um alerta ao atingir 80% e ao ultrapassar."><input inputMode="decimal" placeholder="Sem orçamento" value={edit.budget} onChange={(e) => setEdit({ ...edit, budget: e.target.value })} /></Field>}
          <button className="btn primary big" disabled={!edit.name?.trim()} onClick={() => save(edit)}>Salvar</button>
          {edit.id && <button className="btn danger-ghost big" onClick={() => remove(edit)}><Trash2 size={16} /> Excluir categoria</button>}
          <button className="btn ghost big" onClick={() => setEdit(null)}>Voltar</button>
        </div>
      ) : (
        <>
          <Segmented value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Despesas' }, { value: 'event', label: 'Agenda' }]} />
          <div className="group-body mt">
            {categories[kind].map((c) => (
              <Row key={c.id} icon={<IconBadge name={c.icon} color={c.color} size={30} />} title={c.name} value={c.budget_cents ? `${brl(c.budget_cents)}/mês` : undefined} onClick={() => setEdit({ ...c, budget: centsToInput(c.budget_cents) })} />
            ))}
          </div>
          <button className="btn ghost big mt" onClick={() => setEdit({ name: '', icon: 'dots', color: '#0A84FF', budget: '' })}><Plus size={16} /> Nova categoria</button>
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- Fuso horário
function TzSheet({ value, onSave, onClose }) {
  const all = (Intl.supportedValuesOf?.('timeZone') || ['America/Sao_Paulo', 'America/Manaus', 'America/Fortaleza', 'America/Recife', 'America/Cuiaba', 'America/Rio_Branco', 'America/Noronha', 'Europe/Lisbon', 'UTC']);
  const [q, setQ] = useState('');
  const br = ['America/Sao_Paulo', 'America/Manaus', 'America/Fortaleza', 'America/Recife', 'America/Bahia', 'America/Belem', 'America/Cuiaba', 'America/Campo_Grande', 'America/Porto_Velho', 'America/Boa_Vista', 'America/Rio_Branco', 'America/Noronha'];
  const list = q ? all.filter((z) => z.toLowerCase().includes(q.toLowerCase())) : br;
  return (
    <Sheet open onClose={onClose} title="Fuso horário" tall>
      <input className="search-input" placeholder="Buscar fuso (ex.: Lisbon)" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="group-body mt">
        {list.slice(0, 80).map((z) => <Row key={z} title={z.replace(/_/g, ' ')} value={z === value ? '✓' : undefined} onClick={() => onSave(z)} chevron={false} />)}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Backup
function RestoreSheet({ onClose }) {
  const toast = useToast();
  const { refresh, reloadMe } = useApp();
  const [data, setData] = useState(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  async function restore() {
    setBusy(true);
    try { await api.post('/api/restore', { confirm: 'RESTAURAR', data }); toast('Backup restaurado.', { tone: 'ok' }); await reloadMe(); refresh(); onClose(); } catch (err) { toast(err.message, { tone: 'error' }); } finally { setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title="Restaurar backup">
      <div className="form">
        <p className="muted">Atenção: a restauração <strong>substitui todos os dados atuais</strong> pelos do arquivo. Baixe um backup atual antes, se quiser.</p>
        <input type="file" accept="application/json,.json" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setData(JSON.parse(await f.text())); } catch { toast('Arquivo inválido.', { tone: 'error' }); } }} />
        {data && <p className="small">Arquivo de {data.exported_at?.slice(0, 10)}: {data.expenses?.length || 0} despesas, {data.events?.length || 0} compromissos, {data.recurrences?.length || 0} assinaturas.</p>}
        {data && <Field label='Digite RESTAURAR para confirmar'><input value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>}
        <button className="btn danger big" disabled={!data || typed !== 'RESTAURAR' || busy} onClick={restore}>{busy ? <Spinner size={18} /> : 'Restaurar'}</button>
      </div>
    </Sheet>
  );
}

function EventTrash({ onClose }) {
  const { refresh, tz } = useApp();
  const { data, reload } = useAsync(() => api.get('/api/events/trash', { cache: false }), []);
  return (
    <Sheet open onClose={onClose} title="Compromissos excluídos" tall>
      {!data ? <div className="center pad"><Spinner /></div> : !data.events.length ? <Empty title="Nada por aqui" /> : (
        <div className="group-body">{data.events.map((e) => (
          <Row key={e.id} title={e.title} subtitle={`${relDay(e.date, tz)}${e.time ? ` · ${e.time}` : ''}`}>
            <button className="btn small ghost" onClick={async () => { await api.post(`/api/events/${e.id}/restore`); reload(); refresh(); }}><RotateCcw size={14} /> Recuperar</button>
          </Row>
        ))}</div>
      )}
    </Sheet>
  );
}

const ENTITY = { expense: 'Despesa', event: 'Compromisso', recurrence: 'Assinatura', charge: 'Cobrança', category: 'Categoria', user: 'Conta', backup: 'Backup', memory: 'Memória', income: 'Entrada', account: 'Conta do banco', goal: 'Meta' };
const ACTION = { create: 'criado(a)', update: 'alterado(a)', delete: 'excluído(a)', restore: 'restaurado(a)', purge: 'apagado(a) definitivamente', cancel: 'cancelado(a)', pause: 'pausado(a)', resume: 'reativado(a)', reschedule: 'remarcado', complete: 'concluído', confirm: 'paga', skip: 'ignorada', register: 'criada', settings: 'ajustes alterados', password_change: 'senha alterada', save: 'recebeu dinheiro', withdraw: 'teve uma retirada', undo: 'teve um lançamento desfeito' };
function AuditSheet({ onClose }) {
  const { data } = useAsync(() => api.get('/api/audit?limit=200', { cache: false }), []);
  const label = (e) => {
    const j = JSON.parse(e.after_json || e.before_json || '{}');
    return j.description || j.title || j.name || j.text || '';
  };
  return (
    <Sheet open onClose={onClose} title="Histórico de alterações" tall>
      {!data ? <div className="center pad"><Spinner /></div> : (
        <div className="group-body">{data.entries.map((e) => (
          <Row key={e.id} title={`${ENTITY[e.entity] || e.entity} ${ACTION[e.action] || e.action}`} subtitle={`${label(e)}${e.source ? ` · ${e.source === 'voice' ? 'por voz' : e.source === 'text' ? 'por texto' : e.source}` : ''}`} value={new Date(e.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} />
        ))}</div>
      )}
    </Sheet>
  );
}

function PasswordSheet({ onClose }) {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '' });
  return (
    <Sheet open onClose={onClose} title="Alterar senha">
      <form className="form" onSubmit={async (e) => { e.preventDefault(); try { await api.post('/api/auth/password', f); toast('Senha alterada. Outros aparelhos foram desconectados.', { tone: 'ok' }); onClose(); } catch (err) { toast(err.message, { tone: 'error' }); } }}>
        <Field label="Senha atual"><input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" required /></Field>
        <Field label="Nova senha"><input type="password" minLength={8} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} autoComplete="new-password" required /></Field>
        <button className="btn primary big">Salvar</button>
      </form>
    </Sheet>
  );
}
