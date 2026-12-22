export class AppError extends Error {
  constructor(message, status = 400, code = 'bad_request') {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const notFound = (what = 'Registro') => new AppError(`${what} não encontrado.`, 404, 'not_found');

/** Valida foto (data URL de imagem pequena) e local do clima vindos dos ajustes. */
export function sanitizeProfileSettings(s, settings) {
  if (typeof s.daily_brief === 'boolean') settings.daily_brief = s.daily_brief;
  // Quais contas do Google o usuário ligou (só liga/desliga; nenhum dado do Google é guardado aqui).
  if (s.google && typeof s.google === 'object') settings.google = { ...settings.google, ...Object.fromEntries(['mail', 'calendar'].filter((k) => typeof s.google[k] === 'boolean').map((k) => [k, s.google[k]])) };
  if (s.avatar !== undefined) {
    if (s.avatar === null) delete settings.avatar;
    else if (typeof s.avatar === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s.avatar) && s.avatar.length <= 350_000) settings.avatar = s.avatar;
    else throw new AppError('Foto inválida ou muito grande.');
  }
  if (s.weather !== undefined) {
    if (s.weather === null) delete settings.weather;
    else {
      const lat = Number(s.weather.lat), lon = Number(s.weather.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new AppError('Local do clima inválido.');
      settings.weather = { name: String(s.weather.name || 'Sua localização').slice(0, 80), lat, lon };
    }
  }
}
