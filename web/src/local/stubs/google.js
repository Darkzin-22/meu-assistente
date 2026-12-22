// Contas do Google só existem na versão que abre dentro do Claude. Nas outras, tudo aparece como desligado.
const OFF = { on: false, state: 'off', code: null, note: '', at: null, mails: [], events: [] };
export const configure = () => {};
export const googleAvailable = () => false;
export const useMails = () => OFF;
export const useGoogleEvents = () => OFF;
export const homeRange = () => ({ today: '', end: '' });
export const mergeEvents = (mine) => mine;
export const problem = () => ({ text: '' });
export const retry = () => {};
export const CONNECTORS_URL = '';
