// Data futura para os testes: sempre a mais de 5 dias, para todos os lembretes ainda estarem por vir.
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).split('-').map(Number);
const t = new Date(Date.UTC(y, m - 1, d + 20));
const two = (n) => String(n).padStart(2, '0');

export const day = String(t.getUTCDate());
export const month = MONTHS[t.getUTCMonth()];
export const said = `Dia ${day} de ${month}`; // como a pessoa fala
export const shown = `${two(day)} de ${month.slice(0, 3)}`; // como o app mostra
/** Data e hora em UTC no formato do calendário (São Paulo = UTC-3), com deslocamento em dias. */
export function utc(hour, minute = 0, days = 0) {
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + days, hour + 3, minute)).toISOString().replace(/[-:]|\.\d+/g, '');
}
