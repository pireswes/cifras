// Páginas simuladas com música inventada, no formato de dados que o site usa.
export const URL_BASE = 'https://tabs.ultimate-guitar.com/tab/banda-ficticia/';

const CONTENT = [
  '[Intro]', '[ch]G[/ch]  [ch]D/F#[/ch]  [ch]Em7[/ch]  [ch]C[/ch]  x2', '', '[Verse 1]',
  '[tab][ch]G[/ch]              [ch]D/F#[/ch]', 'Café na mesa e a janela aberta[/tab]',
  '[tab][ch]Em7[/ch]                [ch]Cadd9[/ch]', 'A rua acorda devagar e deserta[/tab]', '',
  '[Chorus]', '', '[tab][ch]C[/ch]         [ch]G[/ch]          [ch]Am7[/ch]       [ch]D[/ch]', 'Deixa o vento levar o que ficou pra depois da chuva[/tab]', '',
  '[Solo]', '[tab]e|-----0-----|--3--2--0--|', 'B|---1---1---|-----------|', 'G|-0-------0-|-----------|[/tab]',
].join('\r\n');

export function pageData(over = {}) {
  return {
    tab: {
      song_name: 'Janela &amp; Café', artist_name: 'Banda Fictícia', type: 'Chords', type_name: 'Chords', username: 'autor_teste',
      tonality_name: 'G', version_description: 'Toque o refrão mais forte.\r\nNo verso, abafe com a palma.', ...over.tab,
    },
    tab_view: {
      wiki_tab: { content: CONTENT }, blocked: false, ug_difficulty: 'intermediate',
      meta: { capo: 2, tuning: { name: 'Standard', value: 'E A D G B E', index: 1 } },
      strummings: [
        { part: 'Verse', denuminator: 8, bpm: 92, is_triplet: 0, measures: [1, 202, 1, 101, 202, 101, 1, 101].map((measure) => ({ measure })) },
        { part: 'Chorus', denuminator: 16, bpm: 92, is_triplet: 0, measures: [3, 202, 1, 101, 2, 202, 1, 101, 202, 101, 1, 101, 3, 202, 201, 103].map((measure) => ({ measure })) },
      ],
      ...over.view,
    },
  };
}

const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const html = (body) => `<!doctype html><meta charset="utf-8"><title>Cifra</title>${body}`;
const store = (data) => html(`<div class="js-store" data-content="${attr(JSON.stringify({ store: { page: { data } } }))}"></div>`);

export const PAGES = {
  completa: () => store(pageData()),
  'sem-ritmo': () => store(pageData({ view: { strummings: [] } })),
  'sem-notas': () => store(pageData({ tab: { version_description: '', username: 'Unregistered' }, view: { meta: [] } })),
  pro: () => store(pageData({ tab: { type: 'Pro', type_name: 'Guitar Pro' } })),
  'so-javascript': () => html(`<script>window.UGAPP = { store: { page: { data: ${JSON.stringify(pageData()).replace(/</g, '\\u003c')} } } }</script>`),
  alterada: () => html(`<h1>Janela Chords by Banda Fictícia</h1><pre>${CONTENT.replace(/\[\/?(ch|tab)\]/g, '')}</pre>`),
  maliciosa: () => store(pageData({ tab: { song_name: '<img src=x onerror="window.__xss=1">', version_description: '</textarea><img src=x onerror="window.__xss=1">&lt;script&gt;window.__xss=1&lt;/script&gt;' } })),
  captcha: () => html('<h1>Verifique que você é humano</h1>'),
};
