import { prefersFlats, transposeChord, shapeShift, transposeKey } from './chords.js';
import { parseLines, groupLines, breakColumns, layoutChords, tokenize, cleanText, fromMarkup, findMeta, remapOverrides, LINE_TYPES } from './parser.js';
import { layoutRhythm } from './rhythm.js';
import { findShapes, drawShape, isStandardTuning, svg } from './diagrams.js';
import { listSongs, saveSong, deleteSong, normalizeSong, makeBackup, mergeBackup, safeUrl } from './store.js';
import { createScroller } from './scroller.js';
import { connect, hasExtension, importLink, isTabLink, toDraft, errorText, ERRORS } from './importer.js';

const $ = (id) => document.getElementById(id);
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
};

const settings = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(`cifras.${k}`)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(`cifras.${k}`, JSON.stringify(v)),
};

let songs = [];
let current = null;
let draft = null;
let shapes = null;

/* ---------- avisos e perguntas ---------- */
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

function ask(title, text, options) {
  const dialog = $('ask');
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  return new Promise((resolve) => {
    dialog.returnValue = '';
    $('ask-buttons').replaceChildren(...options.map(([value, label, cls]) =>
      h('button', { type: 'button', className: cls || '', onclick: () => dialog.close(value) }, label)));
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    dialog.showModal();
  });
}

/* ---------- biblioteca ---------- */
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function renderList() {
  const words = fold($('search').value).split(/\s+/).filter(Boolean);
  const found = songs
    .filter((s) => { const hay = fold(`${s.title} ${s.artist}`); return words.every((w) => hay.includes(w)); })
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const artists = new Map();
  for (const s of found) {
    const key = fold(s.artist);
    if (!artists.has(key)) artists.set(key, { key, name: s.artist || 'Sem artista', songs: [] });
    artists.get(key).songs.push(s);
  }
  // Ordem alfabética, com as músicas sem artista no fim.
  const groups = [...artists.values()].sort((a, b) => !a.key - !b.key || a.name.localeCompare(b.name, 'pt-BR'));
  const closed = new Set(settings.get('closedArtists', []));
  $('list').replaceChildren(...groups.map((g) => {
    const box = h('details', { className: 'artist-group', open: words.length > 0 || !closed.has(g.key) },
      h('summary', {}, h('span', { className: 'artist-name' }, g.name), h('span', { className: 'artist-count' }, g.songs.length)),
      h('ul', {}, g.songs.map((s) => h('li', {},
        h('button', { className: 'song-item', 'aria-current': s.id === current?.id ? 'true' : null, onclick: () => openSong(s.id) }, s.title)))));
    box.firstChild.onclick = () => {
      if (words.length) return; // durante a busca, abrir e fechar não fica salvo
      const now = new Set(settings.get('closedArtists', []));
      if (box.open) now.add(g.key); else now.delete(g.key);
      settings.set('closedArtists', [...now]);
    };
    return h('li', {}, box);
  }));
  if (!found.length && songs.length) $('list').append(h('li', { className: 'none' }, 'Nada encontrado.'));
  $('backup-hint').hidden = settings.get('unsaved', 0) < 5;
}

function markChange() {
  settings.set('unsaved', settings.get('unsaved', 0) + 1);
}

/* ---------- leitura ---------- */
const scroller = createScroller($('scroll'), () => updateToolbar());

const pending = new Map();
function persistSoon(song) {
  clearTimeout(pending.get(song.id));
  pending.set(song.id, setTimeout(() => flush(song), 400));
}
function flush(song) {
  if (!pending.has(song.id)) return;
  clearTimeout(pending.get(song.id));
  pending.delete(song.id);
  if (songs.includes(song)) saveSong(song).then((s) => { song.updatedAt = s.updatedAt; }, () => toast('Não consegui salvar o ajuste.'));
}

function openSong(id) {
  if (current) flush(current);
  scroller.stop();
  current = songs.find((s) => s.id === id) || null;
  settings.set('current', current?.id || null);
  if (current) scroller.speed = current.scrollSpeed;
  $('scroll').scrollTop = 0;
  toggleMenu(false);
  renderSong();
  renderList();
}

function renderEmpty() {
  $('toolbar').hidden = true;
  document.title = 'Cifras';
  $('song').replaceChildren(h('div', { className: 'welcome' },
    h('h1', {}, songs.length ? 'Escolha uma música' : 'Sua primeira cifra'),
    h('p', {}, songs.length ? 'Abra uma cifra da biblioteca ou importe outra pelo link.'
      : 'Cole o link de uma cifra em "Importar por link". O app traz acordes, letra, ritmo e notas do autor, e guarda tudo neste computador.')));
}

// A largura se ajusta ao ritmo, mas a altura e o traço não encolhem.
function drawArrow(dir) {
  const el = svg('svg', { viewBox: '0 0 16 34', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  el.append(svg('path', { d: dir === 'down' ? 'M8 2V31M2 22L8 31L14 22' : 'M8 32V3M2 12L8 3L14 12', 'vector-effect': 'non-scaling-stroke' }));
  return el;
}

function rhythmCard(r) {
  const view = layoutRhythm(r);
  const mark = { palm: 'PM', rest: '', stop: '𝄽', unknown: '?' };
  // Um compasso por linha; o CSS divide a largura pelas posições do maior compasso.
  const bars = [];
  view.beats.forEach((beat, i) => { if (i % view.beatsPerBar === 0) bars.push([]); bars.at(-1).push(beat); });
  const card = h('figure', { className: 'rhythm' },
    h('figcaption', {}, h('strong', {}, view.part || 'Ritmo'), view.bpm ? ` ${view.bpm} BPM` : '', view.triplet ? ', tercinas' : ''),
    h('div', { className: 'beats', role: 'img', 'aria-label': view.beats.flat().map((s) => s.name).join('; ') },
      bars.map((bar) => h('div', { className: 'bar' }, bar.map((beat) => h('span', { className: 'beat' }, beat.map((s) =>
        h('span', { className: `stroke ${s.dir}`, title: s.name },
          h('span', { className: 'over' }, s.accent ? '>' : s.muted ? '×' : ''),
          h('span', { className: 'arrow' }, mark[s.dir] ?? drawArrow(s.dir)),
          h('span', { className: 'count' }, s.label)))))))));
  card.style.setProperty('--slots', Math.max(...bars.map((b) => b.flat().length)));
  return card;
}

function renderSong() {
  if (!current) return renderEmpty();
  const s = current;
  document.title = `${s.title} — Cifras`;
  $('toolbar').hidden = false;
  const facts = [
    ['Capo', s.originalCapo ? `${s.originalCapo}ª casa` : 'sem capo'],
    ['Tom', s.key], ['Afinação', s.tuning], ['Dificuldade', DIFFICULTY[s.difficulty.toLowerCase()] || s.difficulty],
  ].filter(([, v]) => v);
  $('song').replaceChildren(
    h('header', { className: 'song-head' },
      h('h1', {}, s.title),
      s.artist && h('p', { className: 'artist' }, s.artist),
      h('dl', { className: 'facts' }, facts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
      h('p', { className: 'credit' },
        s.tabAuthor && `Cifra de ${s.tabAuthor}. `,
        safeUrl(s.sourceUrl) && h('a', { href: safeUrl(s.sourceUrl), target: '_blank', rel: 'noopener noreferrer' }, 'Ver a fonte'),
        h('button', { className: 'link', onclick: () => openEditor('edit', s) }, 'Editar'),
        h('button', { className: 'link', onclick: removeCurrent }, 'Excluir'))),
    ...(s.notes ? [h('details', { open: true }, h('summary', {}, 'Notas do autor'), h('p', { className: 'notes' }, s.notes))] : []),
    h('aside', { id: 'panel', 'aria-label': 'Acordes e ritmo' },
      h('h2', {}, 'Acordes'), h('div', { id: 'panel-chords' }),
      h('h2', {}, 'Ritmo sugerido'),
      s.rhythms.length ? h('div', { className: 'rhythms' }, s.rhythms.map(rhythmCard)) : h('p', { className: 'hint' }, 'Esta cifra não tem ritmo cadastrado.')),
    h('p', { id: 'tab-warning', className: 'warning', hidden: true }, 'A tablatura continua no tom e no capo originais; só os acordes foram mudados.'),
    h('div', { id: 'sheet' }));
  panelKey = '';
  sheetSize.disconnect();
  sheetSize.observe($('sheet'));
  renderSheet();
  updateToolbar();
}

const DIFFICULTY = { novice: 'iniciante', beginner: 'iniciante', intermediate: 'intermediário', advanced: 'avançado', expert: 'avançado' };

function chordRow(layout, from, to) {
  const row = h('div', { className: 'row chords' });
  let at = from;
  for (const s of layout.spans) {
    if (s.end <= from || s.start >= to) continue;
    const start = Math.max(s.start, from);
    row.append(' '.repeat(Math.max(0, start - at)));
    row.append(s.chord ? h('button', { className: 'chord', type: 'button', onclick: (e) => showChord(e.currentTarget, s.text) }, s.text) : h('span', { className: 'decor' }, s.text.slice(start - s.start, to - s.start)));
    at = Math.min(s.end, to);
  }
  return row;
}

function renderSheet() {
  const sheet = $('sheet');
  if (!sheet || !current) return;
  sheet.style.fontSize = `${current.fontSize}px`;
  const probe = h('span', { className: 'probe' }, 'M'.repeat(50));
  sheet.replaceChildren(probe);
  const columns = Math.floor((sheet.clientWidth - 1) / (probe.getBoundingClientRect().width / 50)) || 80;
  const lines = parseLines(current.sourceText, current.lineOverrides);
  const steps = shapeShift(current);
  const names = lines.filter((l) => l.type === 'chords').flatMap((l) => tokenize(l.text)).filter((t) => t.chord).map((t) => t.text);
  const flats = prefersFlats(names, steps);
  $('tab-warning').hidden = !(steps && lines.some((l) => l.type === 'tab'));

  // A seção já traz o próprio espaço: dispensa as linhas vazias em volta dela.
  const groups = groupLines(lines).filter((g, i, all) => g.kind !== 'empty'
    || (!['section', 'empty', undefined].includes(all[i + 1]?.kind) && all.slice(0, i).findLast((x) => x.kind !== 'empty')?.kind !== 'section'));
  const out = groups.map((g) => {
    if (g.kind === 'empty') return h('div', { className: 'row' }, '\n');
    if (g.kind === 'section') return h('h2', { className: 'section' }, g.rows[0].text.trim().replace(/^\[([^\]]+)\]/, '$1'));
    const rows = g.rows.map((r) => (r.type === 'chords' ? layoutChords(r.text, steps, flats) : { text: r.text }));
    const cuts = breakColumns(rows.map((r) => r.text), columns, g.kind);
    return h('div', { className: `block ${g.kind}` }, cuts.flatMap(([a, b]) => rows.map((r) => {
      if (r.spans) return r.text.slice(a, b).trim() || g.kind === 'chords' ? chordRow(r, a, b) : null;
      const text = r.text.slice(a, b);
      return text.trim() || g.kind === 'tab' ? h('div', { className: 'row' }, text || '\n') : null;
    })));
  });
  sheet.replaceChildren(...out);
  renderPanel([...new Set(names.map((n) => transposeChord(n, steps, flats)))]);
}

// Um diagrama por acorde da música, na ordem em que aparecem e já no tom e capo atuais.
let panelKey = '';
async function renderPanel(names) {
  const key = names.join(' ');
  if (key === panelKey) return;
  panelKey = key;
  const guitar = isGuitar(current);
  if (guitar) try { await loadShapes(); } catch { /* sem os desenhos, ficam os nomes */ }
  if (key !== panelKey || !$('panel-chords')) return; // a música ou o tom mudou enquanto carregava
  $('panel-chords').replaceChildren(
    ...(guitar && !isStandardTuning(current.tuning) ? [h('p', { className: 'hint' }, 'Desenhos para afinação padrão; esta música usa outra.')] : []),
    ...(names.length ? [h('div', { className: 'chord-grid' }, names.map((name) => {
      const found = guitar && shapes && !name.includes('*') ? findShapes(shapes, name) : { shapes: [] };
      return h('button', { type: 'button', className: 'chord-card', title: 'Ver outras posições', onclick: (e) => showChord(e.currentTarget, name) },
        h('span', { className: 'chord-name' }, name),
        found.shapes.length ? drawShape(found.shapes[0], `${found.name}, primeira posição`) : h('span', { className: 'hint' }, name.includes('*') ? 'forma na cifra' : 'sem diagrama'),
        found.droppedBass && h('span', { className: 'hint' }, `sem o baixo ${found.droppedBass}`));
    }))] : [h('p', { className: 'hint' }, 'Nenhum acorde reconhecido.')]));
}

function updateToolbar() {
  if (!current) return;
  $('play').textContent = scroller.running() ? 'Pausar' : 'Rolar';
  $('speed').textContent = scroller.speed;
  const t = current.transpose;
  $('tone').textContent = current.key ? transposeKey(current.key, t) : t > 0 ? `+${t}` : t < 0 ? `−${-t}` : '0';
  $('tone').title = t ? `${t > 0 ? '+' : '−'}${Math.abs(t)} meio(s)-tom(ns)` : 'Tom original';
  $('capo').textContent = current.capo || 'sem';
  $('font').textContent = current.fontSize;
  $('reset').hidden = !t && current.capo === current.originalCapo;
}

const ACTIONS = {
  'speed-': () => { scroller.speed -= 1; current.scrollSpeed = scroller.speed; },
  'speed+': () => { scroller.speed += 1; current.scrollSpeed = scroller.speed; },
  'tone-': () => { current.transpose = current.transpose <= -11 ? 0 : current.transpose - 1; renderSheet(); },
  'tone+': () => { current.transpose = current.transpose >= 11 ? 0 : current.transpose + 1; renderSheet(); },
  'capo-': () => { current.capo = Math.max(0, current.capo - 1); renderSheet(); },
  'capo+': () => { current.capo = Math.min(12, current.capo + 1); renderSheet(); },
  'font-': () => { current.fontSize = Math.max(11, current.fontSize - 1); renderSheet(); },
  'font+': () => { current.fontSize = Math.min(32, current.fontSize + 1); renderSheet(); },
};
function act(name) {
  if (!current) return;
  ACTIONS[name]();
  updateToolbar();
  persistSoon(current);
}

/* ---------- diagramas ---------- */
const isGuitar = (song) => !/uku|bass|baixo/i.test(song.type);
async function loadShapes() {
  shapes ??= await fetch('data/guitar.json').then((r) => { if (!r.ok) throw new Error(); return r.json(); });
}

async function showChord(button, name) {
  const pop = $('chord-pop');
  let body;
  if (!isGuitar(current)) body = [h('p', {}, 'Os diagramas são só para violão.')];
  else {
    try { await loadShapes(); }
    catch { return toast('Não consegui carregar os diagramas.'); }
    const found = findShapes(shapes, name);
    body = [
      name.includes('*') && h('p', {}, 'O * indica uma forma especial: confira na própria cifra. Abaixo, as posições comuns.'),
      found.droppedBass && h('p', {}, `Mostrando ${found.name}. O baixo em ${found.droppedBass} não está no desenho.`),
      !found.droppedBass && found.shapes.length > 0 && found.name !== name.replace(/\*+$/, '') && h('p', {}, `Lido como ${found.name}.`),
      !isStandardTuning(current.tuning) && h('p', {}, 'Desenhos para afinação padrão; esta música usa outra.'),
      found.shapes.length ? h('div', { className: 'shapes' }, found.shapes.map((s, i) => drawShape(s, `${found.name}, posição ${i + 1}`))) : h('p', {}, 'Sem diagrama para este acorde.'),
    ];
  }
  pop.replaceChildren(h('h2', {}, name), ...body.filter(Boolean));
  pop.showPopover();
  const at = button.getBoundingClientRect();
  const size = pop.getBoundingClientRect();
  const below = at.bottom + 8 + size.height < innerHeight;
  pop.style.left = `${Math.max(12, Math.min(at.left, innerWidth - size.width - 12))}px`;
  pop.style.top = `${below ? at.bottom + 8 : Math.max(12, at.top - size.height - 8)}px`;
}

/* ---------- editor e prévia ---------- */
const TYPE_LABEL = { chords: 'acordes', lyrics: 'letra', section: 'seção', tab: 'tab' };
const form = $('editor-form');

async function openEditor(mode, song, warning = '') {
  if ($('editor').open && (await ask('Descartar o que está aberto?', 'Há uma cifra em edição que ainda não foi salva.', [['yes', 'Descartar', 'danger'], ['', 'Continuar editando']])) !== 'yes') return;
  scroller.stop();
  draft = { mode, song: { ...song }, overrides: { ...song.lineOverrides }, text: song.sourceText || '', touched: new Set() };
  $('editor-title').textContent = { import: 'Conferir importação', paste: 'Nova cifra', edit: 'Editar cifra' }[mode];
  $('editor-warning').textContent = warning;
  $('editor-warning').hidden = !warning;
  for (const name of ['title', 'artist', 'key', 'tuning', 'notes', 'sourceText']) form.elements[name].value = song[name] || '';
  form.elements.originalCapo.value = song.originalCapo || 0;
  renderPreview();
  if (!$('editor').open) $('editor').showModal();
  form.elements[mode === 'paste' ? 'sourceText' : 'title'].focus();
}

function renderPreview() {
  const lines = parseLines(draft.text, draft.overrides);
  const cycle = (l) => {
    const next = LINE_TYPES[(LINE_TYPES.indexOf(l.type) + 1) % LINE_TYPES.length];
    if (next === l.auto) delete draft.overrides[l.index]; else draft.overrides[l.index] = next;
    renderPreview();
    $('preview').querySelector(`[data-line="${l.index}"]`)?.focus();
  };
  $('preview').replaceChildren(
    ...(draft.song.rhythms?.length ? [h('div', { className: 'rhythms' }, draft.song.rhythms.map(rhythmCard))] : []),
    ...(draft.text.trim() ? lines.map((l) => h('div', { className: `pv ${l.type}` },
      l.type === 'empty' ? h('span') : h('button', { type: 'button', 'data-line': l.index, 'aria-label': `Linha ${l.index + 1}: ${TYPE_LABEL[l.type]}. Mudar tipo`, onclick: () => cycle(l) }, TYPE_LABEL[l.type]),
      h('span', { className: 'pv-text' }, l.text || '\n'))) : [h('p', { className: 'hint' }, 'A prévia aparece quando você colar a cifra.')]));
}

form.addEventListener('input', (e) => {
  const { name, value } = e.target;
  if (name !== 'sourceText') { draft.touched.add(name); return; }
  let text = cleanText(value);
  let overrides = remapOverrides(draft.text, text, draft.overrides);
  if (/\[ch\]/i.test(value)) ({ text, overrides } = fromMarkup(value));
  draft.text = text;
  draft.overrides = overrides;
  if (draft.mode === 'paste') {
    const meta = findMeta(text);
    if (!draft.touched.has('originalCapo')) form.elements.originalCapo.value = meta.capo;
    if (!draft.touched.has('key')) form.elements.key.value = meta.key;
    if (!draft.touched.has('tuning')) form.elements.tuning.value = meta.tuning;
  }
  renderPreview();
});

$('editor-cancel').onclick = () => cancelEditor();
$('editor').addEventListener('cancel', (e) => { e.preventDefault(); cancelEditor(); });
async function cancelEditor() {
  const dirty = draft.mode !== 'edit' || draft.touched.size || draft.text !== draft.song.sourceText || JSON.stringify(draft.overrides) !== JSON.stringify(draft.song.lineOverrides);
  if (dirty && draft.text.trim() && (await ask('Descartar esta cifra?', 'O que não foi salvo será perdido.', [['yes', 'Descartar', 'danger'], ['', 'Continuar editando']])) !== 'yes') return;
  $('editor').close();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const field = (n) => form.elements[n].value;
  if (!field('title').trim()) { form.elements.title.focus(); return toast('Dê um título à música.'); }
  if (!draft.text.trim()) { form.elements.sourceText.focus(); return toast('A cifra está vazia.'); }
  const originalCapo = Math.min(12, Math.max(0, parseInt(field('originalCapo'), 10) || 0));
  let song = {
    ...draft.song, title: field('title'), artist: field('artist'), key: field('key'), tuning: field('tuning'), notes: field('notes'),
    originalCapo, sourceText: draft.text, lineOverrides: draft.overrides,
  };
  if (draft.mode !== 'edit' || draft.song.originalCapo !== originalCapo) song.capo = originalCapo;

  if (draft.mode === 'import') {
    const same = songs.find((s) => s.sourceUrl && s.sourceUrl === safeUrl(song.sourceUrl));
    if (same) {
      const choice = await ask('Você já tem esta cifra', `"${same.title}" veio do mesmo link. Atualizar substitui o texto, o ritmo e as notas salvas.`, [['update', 'Atualizar', 'primary'], ['copy', 'Criar cópia'], ['', 'Voltar']]);
      if (!choice) return;
      if (choice === 'update') song = { ...same, ...song, id: same.id, createdAt: same.createdAt, capo: same.originalCapo === originalCapo ? same.capo : originalCapo };
    }
  }
  try {
    const saved = await saveSong(song);
    songs = songs.filter((s) => s.id !== saved.id).concat(saved);
    if (current?.id === saved.id) { clearTimeout(pending.get(saved.id)); pending.delete(saved.id); current = null; }
    markChange();
    $('editor').close();
    $('search').value = '';
    openSong(saved.id);
    toast('Cifra salva.');
    navigator.storage?.persist?.();
  } catch {
    toast('Não consegui salvar. Verifique o espaço livre no computador.');
  }
});

async function removeCurrent() {
  const song = current;
  if ((await ask(`Excluir "${song.title}"?`, 'A cifra sai deste computador. Só dá para recuperar por um backup.', [['yes', 'Excluir', 'danger'], ['', 'Manter']])) !== 'yes') return;
  clearTimeout(pending.get(song.id));
  pending.delete(song.id);
  await deleteSong(song.id);
  songs = songs.filter((s) => s !== song);
  current = null;
  markChange();
  openSong(null);
  toast('Cifra excluída.');
}

/* ---------- importação por link ---------- */
function linkStatus(text) {
  $('link-status').textContent = text;
  $('link-status').hidden = !text;
}

const receive = (result) => {
  if (!result?.ok) return linkStatus(errorText(result));
  linkStatus('');
  $('link').value = '';
  return openEditor('import', toDraft(result), result.method === 'texto' ? 'Só consegui ler o texto visível da página. Confira título, capo, ritmo e notas.' : '');
};

$('link-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  let url = $('link').value.trim();
  if (url && !/^\w+:\/\//.test(url)) url = `https://${url}`;
  if (!isTabLink(url)) return linkStatus(ERRORS['bad-link']);
  if (!hasExtension()) return linkStatus('Não encontrei a extensão do Cifras neste navegador. Instale-a no Chrome (passo a passo no README) ou cole o texto da cifra.');
  $('link-go').disabled = true;
  linkStatus('Abrindo a página e lendo a cifra…');
  const result = await importLink(url);
  $('link-go').disabled = false;
  receive(result);
});
$('paste').onclick = () => openEditor('paste', {});

/* ---------- backup ---------- */
$('export').onclick = () => {
  if (!songs.length) return toast('Ainda não há cifras para exportar.');
  const url = URL.createObjectURL(new Blob([makeBackup(songs)], { type: 'application/json' }));
  h('a', { href: url, download: `cifras-${new Date().toLocaleDateString('sv')}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  settings.set('unsaved', 0);
  renderList();
};
$('restore').onclick = () => $('restore-file').click();
$('restore-file').onchange = async (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (!file) return;
  try {
    if (current) flush(current);
    const r = await mergeBackup(await file.text());
    songs = await listSongs();
    openSong(current?.id);
    toast(`Backup importado: ${r.added} nova(s), ${r.updated} atualizada(s), ${r.kept} mantida(s).`);
  } catch (err) {
    toast(err.message || 'Não consegui ler o backup.');
  }
};

/* ---------- aparência, teclado e menu ---------- */
const THEMES = { auto: 'Tema: automático', light: 'Tema: claro', dark: 'Tema: escuro' };
function applyTheme() {
  const t = settings.get('theme', 'auto');
  document.documentElement.dataset.theme = t;
  $('theme').textContent = THEMES[t] || THEMES.auto;
}
$('theme').onclick = () => {
  const order = Object.keys(THEMES);
  settings.set('theme', order[(order.indexOf(settings.get('theme', 'auto')) + 1) % order.length]);
  applyTheme();
};

function toggleMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('menu').setAttribute('aria-expanded', String(open));
}
$('menu').onclick = () => toggleMenu(!document.body.classList.contains('menu-open'));
$('search').oninput = renderList;
function applyPanel() {
  const hidden = settings.get('panelHidden', false);
  document.body.classList.toggle('panel-hidden', hidden);
  $('panel-toggle').textContent = hidden ? 'Mostrar acordes' : 'Ocultar acordes';
}
$('panel-toggle').onclick = () => { settings.set('panelHidden', !settings.get('panelHidden', false)); applyPanel(); };
$('play').onclick = () => scroller.toggle();
$('reset').onclick = () => { current.transpose = 0; current.capo = current.originalCapo; renderSheet(); updateToolbar(); persistSoon(current); };
$('fullscreen').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
document.addEventListener('fullscreenchange', () => { $('fullscreen').textContent = document.fullscreenElement ? 'Sair da tela cheia' : 'Tela cheia'; });
for (const b of document.querySelectorAll('[data-act]')) b.onclick = () => act(b.dataset.act);
// Depois de um clique com o mouse, o espaço volta a controlar a rolagem.
$('toolbar').addEventListener('pointerup', () => setTimeout(() => document.activeElement?.blur?.()));

document.addEventListener('keydown', (e) => {
  if (!current || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.target.closest?.('input, textarea')) return;
  if (e.key === ' ' && !e.target.closest?.('button, a, summary')) { e.preventDefault(); if (!e.repeat) scroller.toggle(); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); act('speed-'); }
  if (e.key === 'ArrowRight') { e.preventDefault(); act('speed+'); }
});

let width = 0;
const sheetSize = new ResizeObserver(([entry]) => {
  if (Math.abs(entry.contentRect.width - width) < 1) return;
  width = entry.contentRect.width;
  requestAnimationFrame(renderSheet);
});
addEventListener('pagehide', () => { if (current) flush(current); });

/* ---------- início ---------- */
applyTheme();
applyPanel();
connect({ onReady: () => {}, onPushed: receive });
try {
  songs = (await listSongs()).map(normalizeSong);
  openSong(settings.get('current', null));
} catch {
  renderEmpty();
  toast('O navegador bloqueou o armazenamento local. Fora do modo anônimo, o app funciona.');
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
