// No site gratuito não há IA conectada (uma chave ali ficaria exposta): o interpretador em português cuida dos comandos.
export const claudeAvailable = () => false;
export const canSearch = () => false;
export const AI_OFF_MESSAGE = 'Isso eu só consigo conversar na versão que abre dentro do Claude. Aqui no site eu registro gastos, marco compromissos e consulto suas finanças e sua agenda.';
export async function thinkWithClaude() { throw new Error(AI_OFF_MESSAGE); }
export async function searchWithClaude() { throw new Error(AI_OFF_MESSAGE); }

// Ler fotos de notas só existe na versão que abre dentro do Claude.
export const canReadPhotos = () => false;
export const photoTypes = () => '';
export async function readPhoto() { throw new Error('Leitura de fotos indisponível nesta versão.'); }
