// Gera data/guitar.json a partir do chords-db (MIT), guardando só posições cujas notas conferem.
// Uso: node tools/build-chords.mjs caminho/para/guitar.json
import { readFileSync, writeFileSync } from 'node:fs';
import { KEYS } from '../src/diagrams.js';
import { pitch } from '../src/chords.js';

const FORMULA = {
  '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7], dim: [0, 3, 6], dim7: [0, 3, 6, 9], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7],
  6: [0, 4, 7, 9], 69: [0, 2, 4, 7, 9], m6: [0, 3, 7, 9], m69: [0, 2, 3, 7, 9], 7: [0, 4, 7, 10], '7sus4': [0, 5, 7, 10],
  '7b5': [0, 4, 6, 10], aug7: [0, 4, 8, 10], 9: [0, 2, 4, 7, 10], '7b9': [0, 1, 4, 7, 10], '7#9': [0, 3, 4, 7, 10],
  11: [0, 2, 4, 5, 7, 10], 13: [0, 2, 4, 5, 7, 9, 10], maj7: [0, 4, 7, 11], maj9: [0, 2, 4, 7, 11], maj13: [0, 2, 4, 5, 7, 9, 11],
  m7: [0, 3, 7, 10], m7b5: [0, 3, 6, 10], m9: [0, 2, 3, 7, 10], m11: [0, 2, 3, 5, 7, 10], mmaj7: [0, 3, 7, 11],
  add9: [0, 2, 4, 7], madd9: [0, 2, 3, 7], add11: [0, 4, 5, 7],
};
// Notas que não podem faltar: as que definem o acorde.
const NEED = { 9: [2, 4, 10], 11: [5, 10], 13: [9, 10], maj9: [2, 11], maj13: [9, 11], m9: [2, 3, 10], m11: [3, 5, 10], 69: [2, 4, 9], m69: [2, 3, 9], '7b9': [1, 4, 10], '7#9': [3, 4, 10], 7: [4, 10], maj7: [4, 11], m7: [3, 10], '': [4], m: [3] };
const OPEN = [40, 45, 50, 55, 59, 64];
const SOURCE = { '': 'major', m: 'minor' };

const src = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const out = {};
let kept = 0, dropped = 0;

for (const key of KEYS) {
  const list = src.chords[key.replace('#', 'sharp')];
  const root = pitch(key);
  out[key] = {};
  const add = (name, positions, formula, need, bass) => {
    const good = positions.filter((p) => {
      const notes = p.frets.flatMap((f, i) => (f < 0 ? [] : [OPEN[i] + (f ? f + p.baseFret - 1 : 0)]));
      const degrees = new Set(notes.map((n) => (n - root + 120) % 12));
      const allowed = bass == null ? formula : [...formula, (bass - root + 12) % 12];
      const ok = [...degrees].every((d) => allowed.includes(d)) && need.every((d) => degrees.has(d))
        && (bass == null ? degrees.has(0) : Math.min(...notes) % 12 === bass);
      ok ? kept++ : dropped++;
      return ok;
    });
    if (good.length) out[key][name] = good.slice(0, 4).map((p) => [p.baseFret, p.frets, p.fingers]);
  };
  for (const [q, formula] of Object.entries(FORMULA)) {
    const found = list.find((c) => c.suffix === (SOURCE[q] ?? q));
    if (found) add(q, found.positions, formula, NEED[q] ?? formula);
  }
  // Power chords: a base não traz posições de três cordas que confiram.
  if (!out[key]['5']) {
    out[key]['5'] = [4, 9].map((open, string) => {
      const fret = (root - open + 12) % 12;
      const put = (v, pad) => Array.from({ length: 6 }, (_, i) => v[i - string] ?? pad);
      return fret ? [fret, put([1, 3, 3], -1), put([1, 3, 4], 0)] : [1, put([0, 2, 2], -1), put([0, 1, 2], 0)];
    }).sort((a, b) => a[0] - b[0]);
  }
  for (const c of list) {
    const m = /^(m?)\/([A-G][#b]?)$/.exec(c.suffix);
    if (!m) continue;
    const f = FORMULA[m[1]];
    add(`${m[1]}/${pitch(m[2])}`, c.positions, f, [0, f[1]], pitch(m[2]));
  }
}
writeFileSync(new URL('../data/guitar.json', import.meta.url), JSON.stringify(out));
console.log({ kept, dropped, semAcorde: KEYS.flatMap((k) => Object.keys(FORMULA).filter((q) => !out[k][q]).map((q) => k + q)) });
