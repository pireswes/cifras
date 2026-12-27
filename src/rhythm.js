// Códigos de batida usados pelo site.
export const STROKES = {
  1: { dir: 'down', name: 'para baixo' },
  2: { dir: 'down', muted: true, name: 'para baixo, abafada' },
  3: { dir: 'down', accent: true, name: 'para baixo, com acento' },
  101: { dir: 'up', name: 'para cima' },
  102: { dir: 'up', muted: true, name: 'para cima, abafada' },
  103: { dir: 'up', accent: true, name: 'para cima, com acento' },
  201: { dir: 'palm', name: 'palm mute' },
  202: { dir: 'rest', name: 'sem batida' },
  203: { dir: 'stop', name: 'silêncio' },
};
const UNKNOWN = { dir: 'unknown', name: 'símbolo não reconhecido' };

function labels(perBeat) {
  if (perBeat === 2) return ['', '&'];
  if (perBeat === 3) return ['', '&', 'a'];
  if (perBeat === 4) return ['', 'e', '&', 'a'];
  return Array.from({ length: perBeat }, () => '');
}

export function layoutRhythm(r) {
  const raw = (r.denominator / 4) * (r.triplet ? 1.5 : 1);
  const perBeat = Number.isInteger(raw) && raw >= 1 ? raw : 1;
  const sub = labels(perBeat);
  // 3/4 quando só fecha compassos de três tempos; senão 4/4.
  const count = r.strokes.length / perBeat;
  const beatsPerBar = count % 4 !== 0 && count % 3 === 0 ? 3 : 4;
  const beats = [];
  r.strokes.forEach((code, i) => {
    const slot = i % perBeat;
    if (slot === 0) beats.push([]);
    beats.at(-1).push({
      ...(STROKES[code] || UNKNOWN),
      label: slot === 0 ? String(((beats.length - 1) % beatsPerBar) + 1) : sub[slot],
    });
  });
  return { part: r.part, bpm: r.bpm, triplet: r.triplet, beats, beatsPerBar };
}
