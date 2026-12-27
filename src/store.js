// Armazenamento local. Toda leitura e gravação de músicas passa por aqui.
import { cleanText, LINE_TYPES } from './parser.js';

const str = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
const int = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);

export function safeUrl(v) {
  try {
    const u = new URL(v);
    return /^https?:$/.test(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

// Tudo que entra (importação, backup, edição) passa por esta limpeza.
export function normalizeSong(s = {}) {
  const now = Date.now();
  const originalCapo = int(s.originalCapo, 0, 12, 0);
  const sourceText = cleanText(str(s.sourceText, 200000));
  const lineCount = sourceText.split('\n').length;
  return {
    id: str(s.id, 80) || crypto.randomUUID(),
    title: str(s.title).trim() || 'Sem título',
    artist: str(s.artist).trim(),
    sourceUrl: safeUrl(s.sourceUrl),
    tabAuthor: str(s.tabAuthor).trim(),
    sourceText,
    lineOverrides: Object.fromEntries(Object.entries(s.lineOverrides || {}).filter(([i, t]) => Number(i) < lineCount && LINE_TYPES.includes(t))),
    notes: str(s.notes, 20000).trim(),
    rhythms: (Array.isArray(s.rhythms) ? s.rhythms : []).slice(0, 30).map((r) => ({
      part: str(r?.part, 120),
      bpm: int(r?.bpm, 0, 400, 0),
      denominator: [4, 8, 16, 32].includes(Number(r?.denominator)) ? Number(r.denominator) : 8,
      triplet: Boolean(r?.triplet),
      strokes: (Array.isArray(r?.strokes) ? r.strokes : []).slice(0, 256).map((c) => int(c, 0, 9999, 0)),
    })).filter((r) => r.strokes.length),
    tuning: str(s.tuning, 60).trim(),
    key: str(s.key, 20).trim(),
    difficulty: str(s.difficulty, 40).trim(),
    type: str(s.type, 40).trim(),
    originalCapo,
    capo: int(s.capo, 0, 12, originalCapo),
    transpose: int(s.transpose, -11, 11, 0),
    scrollSpeed: int(s.scrollSpeed, 1, 20, 5),
    fontSize: int(s.fontSize, 11, 32, 16),
    createdAt: int(s.createdAt, 0, 1e14, now),
    updatedAt: int(s.updatedAt, 0, 1e14, now),
  };
}

let dbPromise;
function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('cifras', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('songs', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('songs', mode);
    const req = work(tx.objectStore('songs'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const listSongs = () => run('readonly', (s) => s.getAll());
export const deleteSong = (id) => run('readwrite', (s) => s.delete(id));

export async function saveSong(song, touch = true) {
  const clean = normalizeSong({ ...song, ...(touch ? { updatedAt: Date.now() } : {}) });
  await run('readwrite', (s) => s.put(clean));
  return clean;
}

export const makeBackup = (songs) => JSON.stringify({ app: 'cifras', version: 1, exportedAt: new Date().toISOString(), songs }, null, 1);

export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Este arquivo não é um backup do Cifras.'); }
  if (data?.app !== 'cifras' || !Array.isArray(data.songs)) throw new Error('Este arquivo não é um backup do Cifras.');
  if (data.version > 1) throw new Error('Este backup foi feito por uma versão mais nova do app.');
  return data.songs.filter((s) => s && typeof s === 'object').map(normalizeSong);
}

// Mescla sem apagar: na mesma música, fica a versão alterada por último.
export function planMerge(current, incoming) {
  const byId = new Map(current.map((s) => [s.id, s]));
  const added = [], updated = [];
  let kept = 0;
  for (const s of incoming) {
    const mine = byId.get(s.id);
    if (!mine) added.push(s);
    else if (s.updatedAt > mine.updatedAt) updated.push(s);
    else kept++;
  }
  return { added, updated, kept };
}

export async function mergeBackup(text) {
  const plan = planMerge(await listSongs(), readBackup(text));
  const write = [...plan.added, ...plan.updated];
  if (write.length) await run('readwrite', (s) => { write.forEach((x) => s.put(x)); });
  return { added: plan.added.length, updated: plan.updated.length, kept: plan.kept };
}
