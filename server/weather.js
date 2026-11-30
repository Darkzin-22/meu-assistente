// Clima via Open-Meteo (gratuito, sem chave). Usado no app (navegador) e no resumo do dia do Jarvis.

const CODES = {
  0: ['céu limpo', 'clear'], 1: ['predominantemente limpo', 'clear'], 2: ['parcialmente nublado', 'partly'], 3: ['nublado', 'cloudy'],
  45: ['neblina', 'fog'], 48: ['neblina', 'fog'],
  51: ['garoa fraca', 'drizzle'], 53: ['garoa', 'drizzle'], 55: ['garoa forte', 'drizzle'], 56: ['garoa gelada', 'drizzle'], 57: ['garoa gelada', 'drizzle'],
  61: ['chuva fraca', 'rain'], 63: ['chuva', 'rain'], 65: ['chuva forte', 'rain'], 66: ['chuva gelada', 'rain'], 67: ['chuva gelada', 'rain'],
  71: ['neve fraca', 'snow'], 73: ['neve', 'snow'], 75: ['neve forte', 'snow'], 77: ['neve', 'snow'],
  80: ['pancadas de chuva', 'rain'], 81: ['pancadas de chuva', 'rain'], 82: ['pancadas fortes de chuva', 'rain'],
  85: ['neve', 'snow'], 86: ['neve forte', 'snow'],
  95: ['trovoadas', 'storm'], 96: ['trovoadas com granizo', 'storm'], 99: ['trovoadas com granizo', 'storm'],
};

export function describeWeather(code) {
  const [desc, kind] = CODES[code] || ['tempo indefinido', 'cloudy'];
  return { desc, kind };
}

export function forecastUrl(lat, lon) {
  const p = new URLSearchParams({
    latitude: String(lat), longitude: String(lon),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto', forecast_days: '1',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

export function geocodeUrl(name) {
  return `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '1', language: 'pt', format: 'json' })}`;
}

/** Converte a resposta da Open-Meteo em um formato simples. */
export function parseForecast(j) {
  const c = j?.current;
  if (!c) return null;
  const { desc, kind } = describeWeather(c.weather_code);
  return {
    temp: c.temperature_2m,
    feels: c.apparent_temperature,
    humidity: c.relative_humidity_2m,
    wind: c.wind_speed_10m,
    isDay: c.is_day === 1,
    code: c.weather_code,
    desc,
    kind,
    max: j.daily?.temperature_2m_max?.[0] ?? null,
    min: j.daily?.temperature_2m_min?.[0] ?? null,
    rain: j.daily?.precipitation_probability_max?.[0] ?? null,
  };
}

export async function fetchWeather({ lat, lon }, { timeoutMs = 3500 } = {}) {
  const res = await fetch(forecastUrl(lat, lon), { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`clima ${res.status}`);
  return parseForecast(await res.json());
}

/** Frase para o Jarvis falar. */
export function weatherSentence(w, place) {
  if (!w) return '';
  let s = `Agora faz ${Math.round(w.temp)} graus${place ? ` em ${place}` : ''}, com ${w.desc}.`;
  if (w.max !== null && w.min !== null) s += ` Máxima de ${Math.round(w.max)} e mínima de ${Math.round(w.min)}.`;
  if (w.rain !== null && w.rain >= 50) s += ` Chance de chuva de ${w.rain}%, leve um guarda-chuva.`;
  return s;
}
