// Clima dentro do Claude: pesquisa sob demanda e guarda por 3 horas (cada consulta usa o plano do usuário).
// Substitui server/weather.js no executor de comandos.
import { weatherWithClaude } from './llm.js';
import { weatherSentence as sentence } from '../../../server/weather.js';

export const weatherSentence = sentence;
const CACHE = 'assist.weather.claude';
const TTL = 3 * 60 * 60 * 1000;
const KINDS = ['clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm'];
let memory = null;

function read() {
  if (memory) return memory;
  try { memory = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { memory = null; }
  return memory;
}
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

/** Última consulta ainda válida para esta cidade, ou null. */
export function cachedWeather(name) {
  const c = read();
  return c && c.name === name && Date.now() - c.at < TTL ? c.data : null;
}

let running = null;
export function askWeather(name) {
  running ||= (async () => {
    const j = await weatherWithClaude(name);
    if (!j?.city || num(j.temp) === null) throw new Error('Não encontrei o clima dessa cidade.');
    const hour = new Date().getHours();
    const data = {
      temp: num(j.temp), feels: num(j.feels), humidity: num(j.humidity), wind: num(j.wind), isDay: hour >= 6 && hour < 18,
      desc: String(j.desc || 'tempo indefinido').slice(0, 60), kind: KINDS.includes(j.kind) ? j.kind : 'cloudy', max: num(j.max), min: num(j.min), rain: num(j.rain),
    };
    const place = { name: String(j.city).slice(0, 80), lat: num(j.lat) ?? 0, lon: num(j.lon) ?? 0 };
    memory = { name: place.name, at: Date.now(), data };
    try { localStorage.setItem(CACHE, JSON.stringify(memory)); } catch { /* fica só na memória */ }
    window.dispatchEvent(new CustomEvent('assist:weather'));
    return { place, data };
  })().finally(() => { running = null; });
  return running;
}

/** Usado pelo resumo do dia: só pesquisa quando o usuário perguntou do clima; senão, usa o que já tem. */
export async function fetchWeather({ name }, { asked = false } = {}) {
  const c = cachedWeather(name);
  if (c) return c;
  if (!asked) throw new Error('sem clima guardado');
  return (await askWeather(name)).data;
}
