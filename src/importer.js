// Conversa com a extensão do navegador, que lê a página a partir do link.
import { fromMarkup } from './parser.js';

let ready = false;
const waiting = new Map();
const post = (msg) => window.postMessage({ source: 'cifras-app', ...msg }, location.origin);

export const ERRORS = {
  'bad-link': 'Use o link de uma cifra, no formato https://tabs.ultimate-guitar.com/tab/…',
  pro: 'Esta versão é Pro/Official. O robô só lê cifras de texto: escolha uma versão "Chords" ou "Tab".',
  'needs-you': 'O site pediu algo de você (login ou verificação) ou a página mudou. A aba ficou aberta: resolva por lá e clique em "Salvar no Cifras" no ícone da extensão.',
  closed: 'A aba foi fechada antes de a leitura terminar.',
  reload: 'A extensão foi atualizada. Recarregue o app e tente de novo.',
  timeout: 'A extensão não respondeu. Recarregue o app e tente de novo.',
};
export const errorText = (r) => ERRORS[r?.code] || `Não consegui ler a página.${r?.detail ? ` (${r.detail})` : ''}`;

export function connect({ onReady, onPushed }) {
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (msg?.source !== 'cifras-ext') return;
    if (msg.type === 'ready') { ready = true; onReady(); }
    if (msg.type === 'pushed') onPushed(msg.result);
    if (msg.type === 'result') { waiting.get(msg.id)?.(msg.result); waiting.delete(msg.id); }
  });
  post({ type: 'hello' });
}

export const hasExtension = () => ready;

export function isTabLink(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === 'tabs.ultimate-guitar.com' && u.pathname.startsWith('/tab/');
  } catch {
    return false;
  }
}

export function importLink(url) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve({ ok: false, code: 'timeout' }); }, 40000);
    post({ type: 'import', id, url });
  });
}

// Resultado da extensão → rascunho de música.
export function toDraft(result) {
  const { content, capo, ...song } = result.song;
  const { text, overrides } = fromMarkup(String(content || ''));
  return { ...song, sourceText: text, lineOverrides: overrides, originalCapo: capo, capo };
}
