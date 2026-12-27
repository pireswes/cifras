// Leitura e transposição de acordes, nas notações americana e brasileira.
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const mod = (n) => ((n % 12) + 12) % 12;

const PART = String.raw`maj|min|dim|aug|sus|add|alt|omit|no|m|M|°|º|ø|Δ|\+|-|[#b]?\d{1,2}|\/[#b]?\d{1,2}|\((?:maj|min|dim|aug|sus|add|omit|no|M|[#b+\-\d,\/ ])+\)`;
const CHORD = new RegExp(String.raw`^([A-G][#b]?)((?:${PART})*)(?:\/([A-G][#b]?))?(\*{0,3})$`);

export const pitch = (note) => mod(NATURAL[note[0]] + (note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0));

export function parseChord(token) {
  const m = CHORD.exec(token.replace(/♯/g, '#').replace(/♭/g, 'b'));
  return m ? { root: m[1], quality: m[2], bass: m[3] || null, mark: m[4] } : null;
}

export function transposeChord(token, steps, useFlats = false) {
  if (mod(steps) === 0) return token;
  const c = parseChord(token);
  if (!c) return token;
  const names = useFlats ? FLATS : SHARPS;
  const move = (n) => names[mod(pitch(n) + steps)];
  return move(c.root) + c.quality + (c.bass ? '/' + move(c.bass) : '') + c.mark;
}

// Escolhe sustenidos ou bemóis pelo tom maior que melhor explica os acordes já transpostos.
export function prefersFlats(tokens, steps) {
  const chords = tokens.map(parseChord).filter(Boolean);
  if (!chords.length) return false;
  let best = { score: -Infinity, tonic: 0 };
  for (let tonic = 0; tonic < 12; tonic++) {
    let score = 0;
    chords.forEach((c, i) => {
      const degree = mod(pitch(c.root) + steps - tonic);
      const minor = /^(m(?!aj)|min|-|dim|°|º|ø)/.test(c.quality);
      if ((minor ? [2, 4, 9, 11] : [0, 5, 7]).includes(degree)) score += 1;
      if (i === 0 && (degree === 0 || (minor && degree === 9))) score += 0.5;
    });
    if (score > best.score) best = { score, tonic };
  }
  return [5, 10, 3, 8, 1].includes(best.tonic);
}

// forma = original + transposição + capo original − capo atual
export const shapeShift = ({ transpose = 0, originalCapo = 0, capo = 0 }) => mod(transpose + originalCapo - capo);

export function transposeKey(key, steps) {
  const m = /^([A-G][#b]?)(.*)$/.exec(key || '');
  if (!m || mod(steps) === 0) return key || '';
  const minor = /^\s*m(?!aj)/i.test(m[2]);
  const p = mod(pitch(m[1]) + steps);
  const flats = [5, 10, 3, 8, 1].includes(mod(p + (minor ? 3 : 0)));
  return (flats ? FLATS : SHARPS)[p] + m[2];
}
