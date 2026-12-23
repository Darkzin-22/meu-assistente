import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, TriangleAlert, Undo2, Pencil, CircleCheck, CircleHelp, CalendarPlus, Volume2, Square, ExternalLink, Camera } from 'lucide-react';
import { api, uid, brl, cap, IS_LOCAL } from './api.js';
import { Sheet, Spinner, useToast } from './ui.jsx';
import { useApp } from './context.js';
import { jarvisStore, useJarvis } from './jarvisStore.js';
import { speak, stopSpeaking, unlockSpeech, setRecordMode, setPlaybackMode, voiceSettings, ttsSupported } from './speech.js';
import { IN_CLAUDE, known, giveUp, kept } from './claude/bridge.js';
import { bumpLevel, startMeter, startOwnMicMeter, stopMeter, isAppleMobile } from './audioLevel.js';
import { transcriptFromEvent } from './transcript.js';
import { closeBrief } from './brief.js';

/** Tudo o que uma resposta diz: o texto do Jarvis e, separado, o que veio do Google. */
const says = (r) => [r.message, r.external].filter(Boolean).join('\n');

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const t of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/aac', 'audio/ogg']) if (MediaRecorder.isTypeSupported?.(t)) return t;
  return '';
}

/**
 * Gravação por voz: "pressione e segure" (ou toque para iniciar / toque para parar).
 * Usa transcrição no servidor quando configurada; senão, o reconhecimento de voz do próprio aparelho.
 */
function useVoice({ serverTranscription, onText, onError }) {
  const [state, setState] = useState('idle'); // idle | starting | recording | transcribing
  const [live, setLive] = useState('');
  const ref = useRef({});

  const useServer = serverTranscription && typeof MediaRecorder !== 'undefined' && navigator.mediaDevices?.getUserMedia;
  // Dentro do Claude: o ditado da plataforma (computador) vem antes do reconhecimento do navegador.
  const [blocked, setBlocked] = useState(false);
  const dictation = IN_CLAUDE ? known('dictation') : null;
  const supported = Boolean(useServer || dictation || (SR && !blocked));

  function startDictation() {
    const r = (ref.current = { startedAt: Date.now(), dictation, text: '', holding: true });
    setLive('');
    const off = [
      dictation.onPartial(({ text }) => { setLive(`${r.text}${text}`.trim()); if (text) bumpLevel(0.55 + Math.random() * 0.3); }),
      dictation.onFinal(({ text }) => { r.text += text; setLive(r.text.trim()); }),
      dictation.onState(({ state: st, reason }) => {
        if (st === 'starting') setState('starting');
        else if (st === 'listening') setState('recording');
        else if (st === 'finishing') setState('transcribing');
        else {
          off.forEach((f) => f());
          setState('idle');
          const text = r.text.trim();
          if (text) return onText(text);
          if (reason === 'not_granted' || reason === 'unavailable') { giveUp('dictation'); return onError('O ditado está desligado para o Jarvis. Escreva a mensagem ou ligue o microfone nas permissões desta página.'); }
          if (reason === 'rate_limited') return onError('O microfone está ocupado. Tente de novo em instantes.');
          if (reason !== 'dismissed' && reason !== 'hidden') onError('Não consegui ouvir nada. Fale um pouco mais perto do microfone.');
        }
      }),
    ];
    // Precisa sair direto do toque, sem nenhuma espera antes.
    dictation.start({ language: 'pt-BR' }).catch(() => {});
  }

  async function start() {
    if (state !== 'idle') return;
    if (dictation) return startDictation();
    const r = (ref.current = { startedAt: Date.now(), stopRequested: false, chunks: [], text: '', committed: '', holding: true, restarts: 0 });
    setLive('');
    setState('starting');
    navigator.vibrate?.(10);
    try {
      if (useServer) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        r.stream = stream;
        const mime = pickMime();
        const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        r.rec = rec;
        rec.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
        rec.onstop = () => finishServer(r, rec.mimeType || mime || 'audio/webm');
        rec.start(250);
        startMeter(stream);
      } else if (SR) {
        const rec = new SR();
        r.sr = rec;
        rec.lang = 'pt-BR';
        rec.interimResults = true;
        rec.continuous = true;
        rec.maxAlternatives = 1;
        rec.onresult = (e) => {
          // Junta sem repetir palavras (o iPhone devolve o texto acumulado).
          const session = transcriptFromEvent(e.results);
          r.text = `${r.committed} ${session}`.trim();
          setLive(r.text);
          bumpLevel(0.55 + Math.random() * 0.3);
        };
        rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') r.error = e.error; };
        rec.onend = () => {
          // O iPhone encerra o reconhecimento nas pausas: se você ainda está segurando o botão, volta a ouvir.
          if (r.holding && !r.error && r.restarts < 6 && Date.now() - r.startedAt < 45000) {
            r.committed = r.text;
            r.restarts++;
            try { rec.start(); return; } catch { /* não deu para reiniciar */ }
          }
          finishSR(r);
        };
        setRecordMode();
        rec.start();
        if (!IN_CLAUDE && !isAppleMobile()) startOwnMicMeter(); // volume real da voz (no iPhone o Safari não permite junto)
      } else {
        throw new Error('unsupported');
      }
      setState('recording');
      if (r.stopRequested) stop();
    } catch (err) {
      cleanup(r);
      setState('idle');
      onError(err.name === 'NotAllowedError' ? 'Permita o acesso ao microfone nas configurações do iPhone (Ajustes › Safari › Microfone).' : 'Não foi possível usar o microfone. Use o campo de texto — o ditado do teclado do iPhone também funciona.');
    }
  }

  function stop() {
    const r = ref.current;
    if (!r) return;
    if (r.dictation) { r.dictation.stop().catch(() => {}); return; }
    r.holding = false;
    if (state === 'starting' || !(r.rec || r.sr)) { r.stopRequested = true; return; }
    navigator.vibrate?.(8);
    if (r.rec && r.rec.state !== 'inactive') r.rec.stop();
    if (r.sr) r.sr.stop();
  }

  function cleanup(r) {
    stopMeter();
    r.stream?.getTracks().forEach((t) => t.stop());
  }

  async function finishServer(r, mime) {
    cleanup(r);
    const dur = Date.now() - r.startedAt;
    const blob = new Blob(r.chunks, { type: mime });
    if (dur < 600 || blob.size < 1500) { setState('idle'); onError('Gravação muito curta. Segure o botão enquanto fala.'); return; }
    setState('transcribing');
    try {
      const form = new FormData();
      form.append('audio', blob, `audio.${mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'}`);
      const { text } = await api.upload('/api/transcribe', form);
      setState('idle');
      if (!text) onError('Não consegui ouvir nada. Tente novamente mais perto do microfone.');
      else onText(text);
    } catch (err) {
      setState('idle');
      onError(err.status === 0 ? 'Sem internet para transcrever o áudio. Digite o comando — ele será enviado quando a conexão voltar.' : err.message);
    }
  }

  function finishSR(r) {
    stopMeter();
    setPlaybackMode();
    setState('idle');
    if (r.error === 'not-allowed' || r.error === 'service-not-allowed') {
      if (IN_CLAUDE) { setBlocked(true); return onError('Este app não libera o microfone para a página. Toque no campo e use o microfone do teclado para ditar.'); }
      return onError('Permita o reconhecimento de voz e o microfone para o app nos Ajustes do iPhone.');
    }
    const text = (r.text || '').trim();
    if (!text) return onError('Não consegui ouvir nada. Segure o botão enquanto fala.');
    onText(text);
  }

  return { state, live, start, stop, supported, consent: Boolean(dictation) };
}

// ---------------------------------------------------------------------------

export default function VoiceDock() {
  const { caps, user, refresh, tab } = useApp();
  const toast = useToast();
  const [text, setText] = useState(() => String(kept.draft || ''));
  useEffect(() => { kept.draft = text; }, [text]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { current } = useJarvis();
  const pressRef = useRef(0);
  const tapMode = useRef(false);
  const inputRef = useRef(null);
  // Os recursos do Claude (ditado, voz) aparecem depois que a página abre.
  const [, redraw] = useState(0);
  useEffect(() => {
    const on = () => redraw((n) => n + 1);
    window.addEventListener('claude:caps', on);
    return () => window.removeEventListener('claude:caps', on);
  }, []);
  const inline = tab === 'inicio'; // na tela inicial, a conversa aparece no console (sem painel)

  const voice = useVoice({
    serverTranscription: caps?.transcription,
    onText: (t) => submit(t, 'voice'),
    onError: (m) => toast(m, { tone: 'warn', duration: 5000 }),
  });

  async function submit(t, source = 'text') {
    t = (t || '').trim();
    if (!t) return;
    unlockSpeech();
    closeBrief({ silence: false });
    const autoSend = source !== 'voice' || user?.settings?.voice_auto_send !== false;
    const id = jarvisStore.start({ transcript: t, source });
    if (!inline) setSheetOpen(true);
    if (!autoSend) { jarvisStore.update(id, { loading: false, editing: true }); return; }
    setText('');
    const client_id = uid();
    window.dispatchEvent(new CustomEvent('jarvis:thinking', { detail: true }));
    // Se demorar (ex.: IA pensando ou pesquisando), avisa que está processando.
    const slow = IN_CLAUDE ? 0 : setTimeout(() => speak('Um momento.'), 2400);
    try {
      const r = await api.queued('/api/command', { text: t, client_id, source }, t);
      clearTimeout(slow);
      if (r.queued) {
        jarvisStore.update(id, { loading: false, response: { results: [{ type: 'answer', message: 'Sem internet: o comando foi salvo e será processado automaticamente quando a conexão voltar.' }] } });
        return;
      }
      jarvisStore.update(id, { loading: false, response: r });
      // Primeiro diz o que vai fazer, depois o resultado.
      speak([r.ack, ...r.results.map(says)].filter(Boolean).join('\n'));
      if (r.results.some((x) => x.type === 'done')) refresh();
      window.dispatchEvent(new CustomEvent('jarvis:answered'));
    } catch (err) {
      clearTimeout(slow);
      jarvisStore.update(id, { loading: false, response: { results: [{ type: 'error', message: err.message }] } });
    } finally {
      window.dispatchEvent(new CustomEvent('jarvis:thinking', { detail: false }));
    }
  }
  /** Foto de nota ou comprovante: vira despesa (ou pergunta, se faltar algo). */
  async function submitPhoto(file) {
    unlockSpeech();
    closeBrief({ silence: false });
    const id = jarvisStore.start({ transcript: 'Foto da nota', source: 'photo', photo: URL.createObjectURL(file) });
    if (!inline) setSheetOpen(true);
    window.dispatchEvent(new CustomEvent('jarvis:thinking', { detail: true }));
    try {
      const r = await api.post('/api/receipt', { photo: file, client_id: uid() });
      jarvisStore.update(id, { loading: false, response: r });
      speak(r.results.map(says).join('\n'));
      if (r.results.some((x) => x.type === 'done')) refresh();
    } catch (err) {
      jarvisStore.update(id, { loading: false, response: { results: [{ type: 'error', message: err.message }] } });
    } finally {
      window.dispatchEvent(new CustomEvent('jarvis:thinking', { detail: false }));
    }
  }
  const photoRef = useRef(null);

  // Se a voz não tocar, explica o motivo mais provável (uma vez por sessão).
  useEffect(() => {
    let warned = false;
    const WHY = {
      sound_off: 'Toque no botão de som, no alto da tela, para ouvir o Jarvis.',
      no_gesture: 'Toque na tela e fale comigo de novo para eu responder em voz alta.',
      rate_limited: 'A voz chegou ao limite por agora. As respostas continuam por escrito.',
      device: 'Não consegui falar. Confira se o iPhone está fora do modo silencioso e com volume, e use Ajustes › Voz do Jarvis › Testar voz.',
    };
    const onFail = (e) => {
      const why = WHY[e.detail];
      if (warned || !why) return;
      warned = true;
      toast(why, { tone: 'warn', duration: 8000 });
    };
    window.addEventListener('jarvis:speech-failed', onFail);
    return () => window.removeEventListener('jarvis:speech-failed', onFail);
  }, [toast]);

  // Permite que a tela inicial envie comandos (atalhos rápidos, correção do texto, toque na esfera).
  useEffect(() => { jarvisStore.submit = submit; jarvisStore.talk = talk; jarvisStore.fill = (t) => { setText(t); inputRef.current?.focus(); }; });
  useEffect(() => { if (inline) setSheetOpen(false); }, [inline]);

  const typeInstead = () => { toast('Toque no campo de texto e use o microfone do teclado para ditar.', { tone: 'warn', duration: 5000 }); inputRef.current?.focus(); };

  // Pressionar e segurar
  const onDown = (e) => {
    e.preventDefault();
    stopSpeaking();
    unlockSpeech();
    if (voice.state === 'recording' && tapMode.current) { tapMode.current = false; voice.stop(); return; }
    if (voice.state !== 'idle') return;
    if (!voice.supported) { typeInstead(); return; }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pressRef.current = Date.now();
    // Com toque na tela, o ditado do Claude só pode começar quando o dedo sai do botão.
    if (voice.consent && e.pointerType !== 'mouse') { tapMode.current = 'on-release'; return; }
    voice.start();
  };
  const onUp = (e) => {
    e.preventDefault();
    if (tapMode.current === 'on-release') { tapMode.current = true; voice.start(); return; }
    if (tapMode.current) return;
    if (voice.state === 'starting' && voice.consent) { tapMode.current = true; return; } // ainda pedindo permissão
    if (Date.now() - pressRef.current < 350) { tapMode.current = true; return; } // toque rápido → modo "toque para parar"
    voice.stop();
  };
  // Toque na esfera e teclado (Enter/Espaço no botão): liga e desliga.
  function talk() {
    if (voice.state === 'recording') { voice.stop(); return; }
    if (voice.state !== 'idle') return;
    stopSpeaking();
    unlockSpeech();
    if (!voice.supported) { typeInstead(); return; }
    tapMode.current = true;
    voice.start();
  }
  useEffect(() => { if (voice.state === 'idle') tapMode.current = false; }, [voice.state]);
  useEffect(() => { window.dispatchEvent(new CustomEvent('jarvis:listening', { detail: voice.state === 'recording' })); }, [voice.state]);

  const recording = voice.state === 'recording' || voice.state === 'starting';

  return (
    <>
      <div className="dock" data-tab={tab}>
        {(recording || voice.state === 'transcribing') && (
          <div className="live-bubble" aria-live="polite">
            {voice.state === 'transcribing' ? <Spinner size={14} /> : <span className="rec-dot" />}
            <span>{voice.live || (voice.state === 'transcribing' ? 'Transcrevendo…' : tapMode.current ? 'Ouvindo… toque para parar' : 'Ouvindo… solte para enviar')}</span>
          </div>
        )}
        <form className={`dock-input ${recording ? 'recording' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(text); }}>
          <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Fale com o Jarvis" enterKeyHint="send" aria-label="Mensagem para o Jarvis" />
          {text && <button className="dock-send" aria-label="Enviar"><ArrowUp size={20} /></button>}
          {caps?.photos && !text && !recording && (
            <button type="button" className="dock-photo" aria-label="Enviar foto de uma nota" disabled={!!current?.loading} onClick={() => photoRef.current?.click()}><Camera size={23} /></button>
          )}
          {caps?.photos && <input ref={photoRef} type="file" accept={caps.photos} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) submitPhoto(f); }} />}
          <button
            type="button"
            className={`mic ${recording ? 'recording' : ''} ${voice.state === 'transcribing' ? 'busy' : ''}`}
            onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp}
            onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => { if (e.detail === 0) talk(); }}
            aria-label={recording ? 'Parar e enviar' : 'Segure para falar'}
          >
            {voice.state === 'transcribing' ? <Spinner size={24} /> : <WaveIcon size={30} />}
          </button>
        </form>
      </div>

      <Sheet open={sheetOpen && !inline && !!current} onClose={() => setSheetOpen(false)} title="Jarvis">
        {current && <JarvisExchange ex={current} />}
      </Sheet>
    </>
  );
}

/** Ícone de ondas sonoras (barras verticais simétricas). Anima enquanto grava. */
function WaveIcon({ size = 32 }) {
  const heights = [5, 10, 7, 14, 20, 14, 7, 10, 5];
  return (
    <svg className="wave-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {heights.map((h, i) => <rect key={i} x={2.2 + i * 2.3} y={12 - h / 2} width="1.2" height={h} rx="0.6" />)}
    </svg>
  );
}

/** Uma troca com o Jarvis: o que você disse + as respostas (com confirmar, escolher, desfazer…). */
export function JarvisExchange({ ex }) {
  const { refresh, tz } = useApp();
  const [editing, setEditing] = useState(!!ex.editing);
  const [draft, setDraft] = useState(ex.transcript);
  useEffect(() => { setEditing(!!ex.editing); setDraft(ex.transcript); }, [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="assistant" data-id={ex.id} data-loading={String(!!ex.loading)} aria-live="polite">
      {editing ? (
        <form className="transcript editing" onSubmit={(e) => { e.preventDefault(); jarvisStore.submit?.(draft, 'text'); }}>
          <textarea autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Corrigir o que você disse" />
          <div className="row-actions">
            <button type="button" className="btn small ghost" onClick={() => setEditing(false)}>Cancelar</button>
            <button className="btn small primary" type="submit">Enviar</button>
          </div>
        </form>
      ) : ex.source === 'photo' ? (
        <div className="transcript photo">{ex.photo && <img src={ex.photo} alt="" onError={(e) => e.currentTarget.remove()} />}<span>{ex.transcript}</span></div>
      ) : (
        <button className="transcript" onClick={() => setEditing(true)} title="Corrigir e enviar de novo">
          <span>{ex.transcript}</span><Pencil size={14} aria-label="Corrigir" />
        </button>
      )}
      {ex.loading && (ex.partial
        ? <p className="reply reply-live">{ex.partial}</p>
        : <div className="thinking"><i /><i /><i /><span>{ex.status || 'Pensando'}</span></div>)}
      {ex.response?.ack && ex.response.results?.some((x) => x.type === 'done') && ex.response.engine === 'claude' && <p className="reply">{ex.response.ack}</p>}
      {ex.response?.results?.map((r, i) => (
        <ResultCard key={i} result={r} tz={tz} onChange={(nr) => { jarvisStore.setResult(ex.id, i, nr); speak(says(nr)); }} onRefresh={refresh} />
      ))}
      {ex.response && <ReplyTools ex={ex} />}
    </div>
  );
}

/** Ouvir de novo / parar, e aviso quando a IA falhou. */
function ReplyTools({ ex }) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    const on = (e) => setSpeaking(!!e.detail);
    window.addEventListener('jarvis:speaking', on);
    return () => window.removeEventListener('jarvis:speaking', on);
  }, []);
  const text = [ex.response.ack, ...(ex.response.results || []).map(says)].filter(Boolean).join('\n');
  const canSpeak = ttsSupported() && voiceSettings().enabled && text;
  return (
    <div className="reply-tools">
      {canSpeak && (speaking
        ? <button className="link-btn" onClick={stopSpeaking}><Square size={14} /> Parar</button>
        : <button className="link-btn" onClick={() => { unlockSpeech(); speak(text); }}><Volume2 size={16} /> Ouvir</button>)}
      {ex.response.fallback_reason && <span className="engine-note">A IA não respondeu; usei o modo básico.</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------

function ResultCard({ result, onChange, onRefresh, tz }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [undone, setUndone] = useState(false);

  async function exec(action, confirmed = false) {
    setBusy(true);
    try {
      const { result: nr } = await api.post('/api/actions/execute', { action, confirmed });
      onChange(nr);
      if (nr.type === 'done') onRefresh();
    } catch (err) {
      toast(err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    setBusy(true);
    try {
      const d = result.data || {};
      if (result.kind === 'expense_created') for (const e of d.expenses) await api.del(`/api/expenses/${e.id}`);
      else if (result.kind === 'event_created') await api.del(`/api/events/${d.event.id}`);
      else if (result.kind === 'recurrence_created') await api.del(`/api/recurrences/${d.recurrence.id}`);
      else if (result.kind === 'expense_updated') await api.patch(`/api/expenses/${d.before.id}`, { amount: d.before.amount_cents / 100, description: d.before.description, date: d.before.date, category_id: d.before.category_id });
      else if (result.kind === 'event_updated') await api.patch(`/api/events/${d.before.id}`, { date: d.before.date, time: d.before.time, title: d.before.title });
      else if (result.undo) await api.post('/api/actions/execute', { action: result.undo, confirmed: true });
      else if (result.kind === 'charge_paid') await api.del(`/api/expenses/${d.expense.id}`);
      else if (result.kind === 'income_created') await api.del(`/api/incomes/${d.income.id}`);
      else if (result.kind === 'goal_created') await api.del(`/api/goals/${d.goal.id}`);
      else if (result.kind === 'goal_moved') await api.del(`/api/goals/${d.goal.id}/moves/${d.move.id}`);
      else if (result.kind === 'goal_deleted') await api.post(`/api/goals/${d.goal.id}/restore`);
      else if (result.kind === 'memory_created') await api.del(`/api/memories/${d.memory.id}`);
      setUndone(true);
      onRefresh();
      toast('Desfeito.');
    } catch (err) {
      toast(err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const canUndo = ['goal_created', 'goal_moved', 'goal_deleted', 'memory_created', 'income_created', 'expense_created', 'event_created', 'recurrence_created', 'expense_updated', 'event_updated', 'recurrence_cancelled', 'charge_paid'].includes(result.kind);

  if (result.type === 'done') {
    return (
      <div className={`result result-done ${undone ? 'undone' : ''}`}>
        <div className="result-icon ok"><CircleCheck size={20} /></div>
        <div className="result-main">
          <div className="result-msg">{undone ? <s>{result.message}</s> : result.message}</div>
          {result.warnings?.map((w, i) => <div key={i} className="result-warn"><TriangleAlert size={14} /> {w}</div>)}
          {result.kind === 'event_created' && result.data.reminders?.length > 0 && !undone && (
            <ul className="reminder-list">
              {result.data.reminders.map((r) => <li key={r.kind}><Check size={12} /> {fmtFire(r.fire_at, tz)}</li>)}
            </ul>
          )}
          {!undone && ['event_created', 'event_updated'].includes(result.kind) && result.data.event?.time && (
            <button className="btn small primary" onClick={() => api.download(`/api/events/${result.data.event.id}/ics`).catch((err) => toast(err.message, { tone: 'error' }))}>
              <CalendarPlus size={14} /> Adicionar ao Calendário{IS_LOCAL ? ' (com alarmes)' : ''}
            </button>
          )}
          {canUndo && !undone && <button className="btn small ghost" disabled={busy} onClick={undo}><Undo2 size={14} /> Desfazer</button>}
        </div>
      </div>
    );
  }
  if (result.type === 'confirm') {
    return (
      <div className="result result-confirm">
        <div className="result-icon warn"><TriangleAlert size={20} /></div>
        <div className="result-main">
          <div className="result-msg">{result.message}</div>
          <div className="row-actions">
            <button className="btn ghost" disabled={busy} onClick={() => onChange({ type: 'answer', message: 'Cancelado. Nada foi alterado.' })}>Cancelar</button>
            <button className="btn danger" disabled={busy} onClick={() => exec(result.action, true)}>{busy ? <Spinner size={16} /> : 'Confirmar'}</button>
          </div>
        </div>
      </div>
    );
  }
  if (result.type === 'choose') {
    return (
      <div className="result">
        <div className="result-icon info"><CircleHelp size={20} /></div>
        <div className="result-main">
          <div className="result-msg">{result.message}</div>
          <div className="choices">
            {result.options.map((o, i) => <button key={i} className="choice" disabled={busy} onClick={() => exec(o.action)}>{o.label}</button>)}
          </div>
        </div>
      </div>
    );
  }
  if (result.type === 'needs_input') return <NeedsInput result={result} busy={busy} onSubmit={(a) => exec(a)} onCancel={() => onChange({ type: 'answer', message: 'Cancelado.' })} />;
  // Respostas do Jarvis: texto corrido, sem cartão, para ler como uma conversa.
  return (
    <div className={`result result-${result.type}`}>
      {result.type === 'error' && <div className="result-icon err"><TriangleAlert size={20} /></div>}
      <div className="result-main">
        <div className="result-msg pre">{result.message}</div>
        {result.external && <div className="result-msg pre external">{result.external}</div>}
        {result.sources?.length > 0 && (
          <ul className="sources">
            {result.sources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> {x.title}</a></li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function fmtFire(iso, tz) {
  return cap(new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)));
}

const FIELD_LABEL = { amount: 'Valor (R$)', description: 'Descrição', title: 'Compromisso', date: 'Data', time: 'Horário', name: 'Nome', day_of_month: 'Dia da cobrança', changes: 'Alteração' };

function NeedsInput({ result, busy, onSubmit, onCancel }) {
  const d = result.draft;
  let fields = [...result.missing];
  if (fields.includes('changes')) {
    fields = d.type === 'update_event' ? ['date', 'time'] : d.type === 'update_recurrence' ? ['amount', 'day_of_month'] : d.type === 'update_goal' ? ['amount', 'date'] : ['amount'];
  }
  const isChanges = result.missing.includes('changes') || d.type === 'update_event';
  const [vals, setVals] = useState(() => Object.fromEntries(fields.map((f) => [f, (isChanges ? d.changes?.[f] : d[f]) ?? ''])));
  const set = (k, v) => setVals((x) => ({ ...x, [k]: v }));
  function send(e) {
    e.preventDefault();
    const conv = {};
    for (const [k, v] of Object.entries(vals)) {
      if (v === '' || v == null) continue;
      if (k === 'amount') conv[k] = Number(String(v).replace(/\./g, '').replace(',', '.'));
      else if (k === 'day_of_month') conv[k] = Number(v);
      else conv[k] = v;
    }
    const a = isChanges ? { ...d, changes: { ...(d.changes || {}), ...conv } } : { ...d, ...conv, missing: null };
    onSubmit(a);
  }
  return (
    <form className="result result-input" onSubmit={send}>
      <div className="result-icon info"><Pencil size={18} /></div>
      <div className="result-main">
        <div className="result-msg">{result.message}</div>
        {d.type === 'create_expense' && d.description && <div className="muted small">{d.description}{d.category ? ` · ${d.category}` : ''}</div>}
        <div className="inline-fields">
          {fields.map((f) => (
            <label key={f} className="inline-field">
              <span>{FIELD_LABEL[f] || f}</span>
              {f === 'date' ? <input type="date" required={!isChanges} value={vals[f]} onChange={(e) => set(f, e.target.value)} />
                : f === 'time' ? <input type="time" required={!isChanges} value={vals[f]} onChange={(e) => set(f, e.target.value)} autoFocus />
                  : f === 'amount' ? <input inputMode="decimal" placeholder="0,00" required={!isChanges} value={vals[f]} onChange={(e) => set(f, e.target.value)} autoFocus />
                    : f === 'day_of_month' ? <input type="number" min="1" max="31" required={!isChanges} value={vals[f]} onChange={(e) => set(f, e.target.value)} />
                      : <input value={vals[f]} required onChange={(e) => set(f, e.target.value)} autoFocus />}
            </label>
          ))}
        </div>
        <div className="row-actions">
          <button type="button" className="btn ghost" onClick={onCancel}>Cancelar</button>
          <button className="btn primary" disabled={busy}>{busy ? <Spinner size={16} /> : 'Salvar'}</button>
        </div>
      </div>
    </form>
  );
}

export { brl };
