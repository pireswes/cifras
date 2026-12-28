// Encontra e desenha posições de acordes para violão em afinação padrão.
import { parseChord, pitch } from './chords.js';

export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const ALIASES = {
  '': ['M', 'maj'], m: ['min', '-'], 5: ['5(no3)'],
  dim: [], dim7: ['°', 'º', '°7', 'º7'], aug: ['+', '5+', '#5', '+5', '(#5)', '(5+)'],
  sus2: ['2'], sus4: ['sus', '4'], 6: [], 69: ['6/9', '6(9)', '6(/9)'], m6: ['min6', '-6'], m69: ['m6/9', 'm6(9)'],
  7: [], '7sus4': ['7sus', '7/4', '7(4)', '7(sus4)', '4/7', 'sus4/7'],
  '7b5': ['7(b5)', '7/5-', '7(5-)'], aug7: ['7#5', '7(#5)', '7/5+', '7(5+)', '+7', '5+/7'],
  9: ['7/9', '7(9)'], '7b9': ['7(b9)', '7/9-', '7(9-)', '7/b9'], '7#9': ['7(#9)', '7/9+', '7(9+)', '7/#9'],
  11: ['7/11', '7(11)'], 13: ['7/13', '7(13)'],
  maj7: ['7M', 'M7', '7+', 'Δ', '(maj7)', 'Δ7', '(7M)'], maj9: ['7M/9', '7M(9)', 'M9', '7+/9', 'maj7/9', '9M'], maj13: ['7M(13)', '7M/13'],
  m7: ['min7', '-7', 'm(7)'], m7b5: ['m7(b5)', 'm7/5-', 'm7(5-)', 'ø', 'ø7', '-7b5', 'min7b5'],
  m9: ['m7/9', 'm7(9)', 'min9'], m11: ['m7/11', 'm7(11)', 'min11'],
  mmaj7: ['m7+', 'm(maj7)', 'm7M', 'mM7', 'm(7M)'],
  add9: ['(add9)', '(9)', 'add2'], madd9: ['m(add9)', 'm(9)'], add11: ['(add11)', 'add4', '(add4)'],
};
const CANON = new Map();
for (const [name, list] of Object.entries(ALIASES)) for (const a of [name, ...list]) CANON.set(a, name);

export function findShapes(db, token) {
  const chord = parseChord(token);
  if (!chord) return { shapes: [], name: token };
  const quality = CANON.get(chord.quality);
  if (quality === undefined) return { shapes: [], name: token };
  const table = db[KEYS[pitch(chord.root)]] || {};
  const base = chord.root + quality;
  const bass = chord.bass && pitch(chord.bass) !== pitch(chord.root) ? chord.bass : null;
  if (bass) {
    const exact = table[`${quality}/${pitch(bass)}`];
    if (exact) return { shapes: exact, name: `${base}/${bass}` };
  }
  return { shapes: table[quality] || [], name: base, droppedBass: bass };
}

// A mesma forma vale quando todas as cordas sobem ou descem juntas.
export function isStandardTuning(tuning) {
  const notes = (tuning || '').trim().split(/[\s-]+/).filter(Boolean);
  if (!notes.length) return true;
  if (notes.length !== 6 || !notes.every((n) => /^[A-Ga-g][#b]?$/.test(n))) return false;
  const p = notes.map((n) => pitch(n[0].toUpperCase() + n.slice(1)));
  return [0, 5, 10, 3, 7, 0].every((d, i) => (p[i] - p[0] + 12) % 12 === d);
}

const NS = 'http://www.w3.org/2000/svg';
export const svg = (tag, attrs, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
};

// shape = [casa inicial, trastes[6], dedos[6]]; traste -1 = corda não tocada.
export function drawShape([baseFret, frets, fingers], label) {
  const rows = Math.max(4, ...frets);
  const [x0, y0, dx, dy] = [28, 28, 19, 23];
  const root = svg('svg', { viewBox: `0 0 146 ${y0 + rows * dy + 10}`, class: 'diagram', role: 'img', 'aria-label': label });
  const x = (s) => x0 + s * dx;
  for (let r = 0; r <= rows; r++) {
    root.append(svg('line', { x1: x(0), x2: x(5), y1: y0 + r * dy, y2: y0 + r * dy, class: r === 0 && baseFret === 1 ? 'nut' : 'fret' }));
  }
  for (let s = 0; s < 6; s++) root.append(svg('line', { x1: x(s), x2: x(s), y1: y0, y2: y0 + rows * dy, class: 'string' }));
  if (baseFret > 1) root.append(svg('text', { x: x0 - 9, y: y0 + dy / 2 + 4, class: 'base', 'text-anchor': 'end' }, `${baseFret}ª`));
  // Pestana: mesmo dedo, no mesmo traste, em mais de uma corda.
  for (const f of new Set(fingers.filter(Boolean))) {
    const on = frets.map((v, i) => (fingers[i] === f ? i : -1)).filter((i) => i >= 0);
    if (on.length > 1 && on.every((i) => frets[i] === frets[on[0]])) {
      root.append(svg('rect', { x: x(on[0]) - 7.5, y: y0 + (frets[on[0]] - 0.5) * dy - 7.5, width: (on.at(-1) - on[0]) * dx + 15, height: 15, rx: 7.5, class: 'dot' }));
    }
  }
  frets.forEach((f, s) => {
    if (f <= 0) return root.append(svg('text', { x: x(s), y: y0 - 9, class: 'open', 'text-anchor': 'middle' }, f < 0 ? '×' : '○'));
    const cy = y0 + (f - 0.5) * dy;
    root.append(svg('circle', { cx: x(s), cy, r: 7.5, class: 'dot' }));
    if (fingers[s]) root.append(svg('text', { x: x(s), y: cy + 3.6, class: 'finger', 'text-anchor': 'middle' }, fingers[s]));
  });
  return root;
}
