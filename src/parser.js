// Transforma texto de cifra em linhas tipadas e prepara as quebras de linha.
import { parseChord, transposeChord } from './chords.js';

export const LINE_TYPES = ['chords', 'lyrics', 'section', 'tab'];

const DECOR = /^(?:[|:\-–—.,%*~/\\()]+|\(?\d{0,2}[xX]\d{0,2}\)?|\(?[xX]\s?\d{1,2}\)?|N\.?C\.?|riff|bis|\[[^\]]*\]|->|=>)$/i;
const SECTION_WORDS = 'intro|introdução|verse|verso|estrofe|pre-?chorus|pré-?refrão|chorus|refrão|bridge|ponte|outro|final|solo|interlude|interlúdio|instrumental|coda|hook|parte|primeira parte|segunda parte';
const SECTION = new RegExp(String.raw`^\s*(?:\[[^\]]+\]\s*(?:\(?x?\d+x?\)?)?|(?:${SECTION_WORDS})(?:\s+\w{1,3})?\s*:)\s*$`, 'i');

export function cleanText(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '')
    .replace(/\t/g, '    ').split('\n').map((l) => l.trimEnd()).join('\n').replace(/^\n+|\n+$/g, '');
}

// Quebra uma linha em pedaços com a coluna de cada um; acordes ficam marcados.
export function tokenize(line) {
  const out = [];
  for (const m of line.matchAll(/\[[^\]]*\]|\S+/g)) {
    if (parseChord(m[0])) { out.push({ text: m[0], col: m.index, chord: true }); continue; }
    // Casos como "(Am", "G-D-Em" ou "|Am|".
    const pieces = [...m[0].matchAll(/[|,()]|-(?=[A-G|(]|$)|(?:[^|,()\-]|\([^()]*\)|-(?![A-G|(]|$))+/g)];
    if (pieces.length > 1 && pieces.some((p) => parseChord(p[0])) && pieces.every((p) => parseChord(p[0]) || DECOR.test(p[0]))) {
      for (const p of pieces) out.push({ text: p[0], col: m.index + p.index, chord: Boolean(parseChord(p[0])) });
    } else out.push({ text: m[0], col: m.index, chord: false });
  }
  return out;
}

export function classifyLine(line) {
  if (!line.trim()) return 'empty';
  if (SECTION.test(line)) return 'section';
  if (/^\s*(?:[A-Ga-g][#b]?)?\s*[|:-]/.test(line) && /--/.test(line) && (line.match(/[-|\d]/g) || []).length > line.trim().length * 0.6) return 'tab';
  const tokens = tokenize(line);
  if (tokens.some((t) => t.chord) && tokens.every((t) => t.chord || DECOR.test(t.text))) return 'chords';
  return 'lyrics';
}

export function parseLines(text, overrides = {}) {
  return text.split('\n').map((line, index) => {
    const auto = classifyLine(line);
    const type = auto === 'empty' ? auto : overrides[index] || auto;
    return { index, text: line, type, auto };
  });
}

// O site marca cada acorde com [ch]; isso vale mais que a nossa dedução.
export function fromMarkup(content) {
  const marked = cleanText(content.replace(/\[\/?tab\]/gi, ''));
  const strip = (l) => l.replace(/\[\/?ch\]/gi, '');
  const source = marked.split('\n');
  const text = source.map((l) => strip(l).trimEnd()).join('\n');
  const overrides = {};
  if (/\[ch\]/i.test(marked)) {
    source.forEach((raw, i) => {
      const auto = classifyLine(strip(raw).trimEnd());
      const has = /\[ch\]/i.test(raw);
      if (has && auto !== 'chords' && auto !== 'tab') overrides[i] = 'chords';
      if (!has && auto === 'chords' && !/[|%]/.test(raw)) overrides[i] = 'lyrics';
    });
  }
  return { text, overrides };
}

// Mantém as correções manuais quando o texto é editado.
export function remapOverrides(oldText, newText, overrides) {
  const byLine = new Map();
  oldText.split('\n').forEach((l, i) => { if (overrides[i]) byLine.set(l, overrides[i]); });
  const out = {};
  newText.split('\n').forEach((l, i) => { if (byLine.has(l)) out[i] = byLine.get(l); });
  return out;
}

export function findMeta(text) {
  const head = text.split('\n').slice(0, 40).join('\n');
  const capo = /\bcapo(?:traste)?\b[^\d\n]{0,14}(\d{1,2})/i.exec(head);
  const key = /^\s*(?:key|tom)\s*:\s*([A-G][#b]?m?)\b/im.exec(head);
  const tuning = /^\s*(?:tuning|afinação)\s*:\s*((?:[A-Ga-g][#b]?[ -]?){6})\s*$/im.exec(head);
  const capoNumber = capo ? Number(capo[1]) : 0;
  return { capo: capoNumber <= 12 ? capoNumber : 0, key: key?.[1] || '', tuning: tuning?.[1].trim() || '' };
}

// Transpõe sem desalinhar: cada acorde volta à coluna original sempre que couber.
export function layoutChords(line, steps = 0, flats = false) {
  const spans = [];
  let text = '';
  let prevEnd = 0;
  for (const t of tokenize(line)) {
    const value = t.chord ? transposeChord(t.text, steps, flats) : t.text;
    const gap = t.col > prevEnd ? 1 : 0;
    const col = Math.max(t.col, text.length + (text.length ? gap : 0));
    text = text.padEnd(col) + value;
    spans.push({ start: col, end: col + value.length, text: value, chord: t.chord });
    prevEnd = t.col + t.text.length;
  }
  return { text, spans };
}

// Agrupa linhas que precisam quebrar juntas: acorde + letra, ou um bloco de tablatura.
export function groupLines(lines) {
  const groups = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = lines[i + 1];
    if (l.type === 'tab' || (l.type === 'chords' && next?.type === 'tab')) {
      const rows = [l];
      while (lines[i + 1]?.type === 'tab') rows.push(lines[++i]);
      groups.push({ kind: 'tab', rows });
    } else if (l.type === 'chords' && next?.type === 'lyrics') {
      groups.push({ kind: 'pair', rows: [l, lines[++i]] });
    } else groups.push({ kind: l.type, rows: [l] });
  }
  return groups;
}

// Intervalos [início, fim) que cabem na largura, sem cortar palavra nem acorde.
export function breakColumns(rows, width, kind = 'pair') {
  const total = Math.max(0, ...rows.map((r) => r.length));
  const max = Math.max(8, width);
  const out = [];
  let pos = 0;
  const free = (r, b) => b >= r.length || r[b] === ' ' || r[b - 1] === ' ';
  const bar = (r, b) => b >= r.length || r[b - 1] === '|' || r[b - 1] === ' ';
  while (total - pos > max) {
    let cut = 0;
    const seek = (ok, floor) => { for (let b = pos + max; !cut && b > floor; b--) if (ok(b)) cut = b; };
    if (kind === 'tab') seek((b) => rows.every((r) => bar(r, b)), pos + max * 0.4);
    else seek((b) => rows.every((r) => free(r, b)), pos + max * 0.3);
    if (!cut) seek((b) => free(rows[0], b), pos);
    if (!cut) cut = pos + max;
    out.push([pos, cut]);
    pos = cut;
    while (pos < total && rows.every((r) => pos >= r.length || r[pos] === ' ')) pos++;
  }
  if (pos < total || !out.length) out.push([pos, total]);
  return out;
}
