import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseChord, transposeChord, prefersFlats, shapeShift, transposeKey, pitch } from '../src/chords.js';
import { classifyLine, layoutChords, fromMarkup, breakColumns, groupLines, parseLines, remapOverrides, findMeta, cleanText, tokenize } from '../src/parser.js';
import { layoutRhythm } from '../src/rhythm.js';
import { findShapes, isStandardTuning, KEYS } from '../src/diagrams.js';

const db = JSON.parse(readFileSync(new URL('../data/guitar.json', import.meta.url)));

test('reconhece acordes americanos e brasileiros', () => {
  for (const c of ['C', 'F#m7', 'Bb', 'Cadd9', 'D/F#', 'C7+', 'Bm7(b5)', 'E7/4', 'A7/13-', 'Gm7/5-', 'C7M(9)', 'G#°', 'Dsus2/A', 'Am7*', 'C5+', 'Cmaj7', 'Fm(maj7)'])
    assert.ok(parseChord(c), c);
  for (const w of ['Ela', 'Amor', 'Dado', 'Eu', 'Gado', 'Add', 'Do', 'H', 'Face', 'C.', 'Bea']) assert.equal(parseChord(w), null, w);
});

test('separa linhas de acordes, letra, seções e tablatura', () => {
  const is = (type, ...lines) => lines.forEach((l) => assert.equal(classifyLine(l), type, l));
  is('chords', 'Am   G', 'A', 'E', '  C  G/B  Am  x2', 'N.C.   G', '| Am | G | % |', 'G-D-Em', '(Am  G)', '[Intro] D9 G/B', 'Am (x4)', 'G  D  -  Em');
  is('lyrics', 'A casa caiu', 'E agora eu vou', 'A lonely road', 'Em casa', 'Am I the one', 'e a');
  is('section', '[Verse 1]', '[Refrão]', 'Refrão:', 'Verse 2:', '[Chorus] x2');
  is('tab', 'e|--0--2--3--|', 'E|-----------|', 'B|--1h3---5b7--|', '|---0---|---2---|', 'D |---7/9-----|', 'e--0--2--3--');
  is('empty', '', '   ');
});

test('transpõe raiz e baixo e preserva a qualidade', () => {
  assert.equal(transposeChord('D/F#', 2), 'E/G#');
  assert.equal(transposeChord('Bm7(b5)', 1), 'Cm7(b5)');
  assert.equal(transposeChord('C7+', -1), 'B7+');
  assert.equal(transposeChord('A', 1, true), 'Bb');
  assert.equal(transposeChord('Cb', 1), 'C');
  assert.equal(transposeChord('Eb', 0), 'Eb');
  assert.equal(transposeChord('Eb', 12), 'Eb');
});

test('ida e volta em 12 tons devolve as mesmas notas', () => {
  for (const c of ['C', 'F#m7', 'D/F#', 'Bbmaj7']) for (let i = 1; i < 12; i++) {
    const a = parseChord(transposeChord(transposeChord(c, i, i % 2 === 0), 12 - i));
    const b = parseChord(c);
    assert.equal(pitch(a.root), pitch(b.root));
    assert.equal(a.quality, b.quality);
    if (b.bass) assert.equal(pitch(a.bass), pitch(b.bass));
  }
});

test('escolhe bemóis ou sustenidos conforme o tom', () => {
  const g = ['G', 'D', 'Em', 'C'];
  assert.equal(prefersFlats(g, 3), true); // Si bemol
  assert.equal(prefersFlats(g, 2), false); // Lá
  assert.equal(prefersFlats(g, 10), true); // Fá
  assert.equal(transposeKey('Am', 3), 'Cm');
  assert.equal(transposeKey('G', 3), 'Bb');
  assert.equal(transposeKey('Em', 2), 'F#m');
});

test('capo recalcula a forma e mantém o som', () => {
  assert.equal(shapeShift({ transpose: 0, originalCapo: 2, capo: 2 }), 0);
  assert.equal(shapeShift({ transpose: 0, originalCapo: 2, capo: 0 }), 2);
  assert.equal(shapeShift({ transpose: 2, originalCapo: 0, capo: 2 }), 0);
  for (let t = -11; t < 12; t++) for (let o = 0; o < 12; o++) for (let c = 0; c < 12; c++)
    assert.equal((shapeShift({ transpose: t, originalCapo: o, capo: c }) + c - t - o + 48) % 12, 0);
});

test('transpor mantém cada acorde na coluna da letra', () => {
  const line = 'G       D/F#    Em   C';
  const { text, spans } = layoutChords(line, 1);
  assert.deepEqual(spans.map((s) => s.start), tokenize(line).map((t) => t.col));
  assert.equal(text, 'G#      D#/G    Fm   C#');
  assert.equal(layoutChords('G A B', 1).text, 'G# A# C');
  assert.equal(layoutChords('G-D-Em', 1).text, 'G#-D#-Fm');
});

test('usa as marcações do site e ainda reconhece a letra', () => {
  const { text, overrides } = fromMarkup('[Verse]\r\n[tab][ch]Am[/ch]    [ch]G[/ch] (let ring)\r\nUma linha qualquer[/tab]\r\nA\r\n');
  assert.equal(text, '[Verse]\nAm    G (let ring)\nUma linha qualquer\nA');
  assert.deepEqual(overrides, { 1: 'chords', 3: 'lyrics' });
});

test('quebra acorde e letra juntos, sem cortar nem perder nada', () => {
  const rows = ['C             G/B          Am7            F', 'uma frase bem comprida para testar a quebra'];
  for (const width of [12, 18, 25, 40]) {
    const cuts = breakColumns(rows, width);
    for (const [a, b] of cuts) assert.ok(b - a <= width);
    for (const r of rows) assert.equal(cuts.map(([a, b]) => r.slice(a, b)).join('').replace(/\s/g, ''), r.replace(/\s/g, ''));
    for (const [a, b] of cuts) for (const s of layoutChords(rows[0]).spans) assert.ok(s.end <= a || s.start >= b || (s.start >= a && s.end <= b), `acorde cortado em ${width}`);
  }
  assert.deepEqual(breakColumns([''], 20), [[0, 0]]);
  assert.equal(breakColumns(['x'.repeat(50)], 20).length, 3);
});

test('tablatura quebra nas barras e continua agrupada', () => {
  const g = groupLines(parseLines('Am\ne|---0---|---1---|\nB|---1---|---1---|\nletra'));
  assert.deepEqual(g.map((x) => [x.kind, x.rows.length]), [['tab', 3], ['lyrics', 1]]);
  assert.deepEqual(breakColumns(g[0].rows.slice(1).map((r) => r.text), 12, 'tab'), [[0, 10], [10, 18]]);
});

test('correções manuais sobrevivem à edição', () => {
  assert.deepEqual(remapOverrides('a\nA\nb', 'novo\na\nA\nb', { 1: 'lyrics' }), { 2: 'lyrics' });
});

test('lê capo, tom e afinação do texto colado', () => {
  assert.deepEqual(findMeta('Capo: 2nd fret\nKey: Em\nTuning: E A D G B E'), { capo: 2, key: 'Em', tuning: 'E A D G B E' });
  assert.equal(findMeta('Capotraste na 5ª casa').capo, 5);
  assert.equal(findMeta('No capo').capo, 0);
  assert.equal(cleanText('\n\nA\u00a0B  \r\nC\n'), 'A B\nC');
});

test('ritmo: divide em tempos, inclusive tercinas e 3/4', () => {
  const a = layoutRhythm({ part: 'Verse', bpm: 80, denominator: 16, triplet: false, strokes: [1, 202, 2, 101, 3, 202, 999, 103, 1, 202, 1, 101, 1, 201, 203, 102] });
  assert.equal(a.beats.length, 4);
  assert.deepEqual(a.beats[0].map((s) => s.label), ['1', 'e', '&', 'a']);
  assert.equal(a.beats[1][2].dir, 'unknown');
  assert.equal(layoutRhythm({ denominator: 8, triplet: true, strokes: Array(12).fill(1) }).beats.length, 4);
  assert.equal(layoutRhythm({ denominator: 8, triplet: false, strokes: Array(6).fill(1) }).beatsPerBar, 3);
  assert.equal(layoutRhythm({ denominator: 4, triplet: true, strokes: Array(6).fill(1) }).beats.length, 6);
});

test('diagramas: encontra a forma certa e avisa quando ignora o baixo', () => {
  assert.deepEqual(findShapes(db, 'C').shapes[0][1], [-1, 3, 2, 0, 1, 0]);
  assert.equal(findShapes(db, 'C7+').name, 'Cmaj7');
  assert.equal(findShapes(db, 'D/F#').droppedBass, undefined);
  assert.equal(findShapes(db, 'Am7/G').droppedBass, 'G');
  assert.equal(findShapes(db, 'C7(b9,#11)').shapes.length, 0);
  for (const k of KEYS) for (const q of ['', 'm', '7', 'm7', 'maj7', 'sus4', 'add9', '9', 'm7b5', 'dim7', '6', '5']) assert.ok(findShapes(db, k + q).shapes.length, k + q);
});

test('afinação: aceita a padrão e as que mantêm os intervalos', () => {
  for (const t of ['', 'E A D G B E', 'Eb Ab Db Gb Bb Eb', 'D G C F A D']) assert.ok(isStandardTuning(t), t);
  for (const t of ['D A D G B E', 'G C E A', 'D A D F# A D']) assert.ok(!isStandardTuning(t), t);
});
