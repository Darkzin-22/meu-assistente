// Clima na tela inicial (Open-Meteo, gratuito). Guarda em cache por 20 minutos.
import { forecastUrl, geocodeUrl, parseForecast } from '../../server/weather.js';
import { IN_CLAUDE } from './claude/bridge.js';

const CACHE = 'assist.weather.v1';
const TTL = 20 * 60 * 1000;

/** Dentro do Claude, a página não acessa serviços de clima: mostra a última consulta e pesquisa quando o usuário pede. */
export const WEATHER_ON_DEMAND = IN_CLAUDE;
export async function refreshWeather(loc) { return (await (await import('./claude/weather.js')).askWeather(loc.name)).data; }

export async function getWeather(loc) {
  if (!loc || loc.lat === undefined) return null;
  if (IN_CLAUDE) return (await import('./claude/weather.js')).cachedWeather(loc.name);
  const key = `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`;
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (c && c.key === key && Date.now() - c.at < TTL) return c.data;
  } catch { /* sem cache */ }
  const res = await fetch(forecastUrl(loc.lat, loc.lon));
  if (!res.ok) throw new Error('Clima indisponível');
  const data = parseForecast(await res.json());
  try { localStorage.setItem(CACHE, JSON.stringify({ key, at: Date.now(), data })); } catch { /* sem cache */ }
  return data;
}

export async function findCity(name) {
  if (IN_CLAUDE) return (await (await import('./claude/weather.js')).askWeather(name)).place;
  const res = await fetch(geocodeUrl(name));
  if (!res.ok) throw new Error('Busca indisponível');
  const j = await res.json();
  const r = j.results?.[0];
  if (!r) return null;
  return { name: [r.name, r.admin1].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude };
}

export function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Localização indisponível neste aparelho.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ name: 'Sua localização', lat: p.coords.latitude, lon: p.coords.longitude }),
      () => reject(new Error('Permita o acesso à localização ou digite sua cidade.')),
      { timeout: 10000, maximumAge: 3600000 },
    );
  });
}
