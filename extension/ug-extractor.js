// Lê os dados de uma cifra de texto na página do Ultimate Guitar.
// Se o site mudar e a importação parar, este é o arquivo a ajustar.
(() => {
  const REJECTED_TYPES = /\b(pro|power|official|video)\b/i;

  const decoder = (doc) => (value) => {
    if (value == null) return '';
    const s = String(value);
    if (!s.includes('&')) return s;
    const el = doc.createElement('textarea'); // textarea não executa conteúdo
    el.innerHTML = s;
    return el.value;
  };

  const toInt = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : 0;
  };

  function readStore(doc) {
    const el = doc.querySelector('.js-store[data-content]');
    if (!el) return null;
    try {
      const data = JSON.parse(el.getAttribute('data-content'))?.store?.page?.data;
      return data?.tab ? { tab: data.tab, tab_view: data.tab_view } : null;
    } catch {
      return null;
    }
  }

  function fromData(data, doc, pageUrl) {
    const text = decoder(doc);
    const tab = data.tab || {};
    const view = data.tab_view || {};
    const meta = view.meta && !Array.isArray(view.meta) ? view.meta : {};
    const type = text(tab.type_name || tab.type);
    if (REJECTED_TYPES.test(`${type} ${tab.type}`)) return { ok: false, code: 'pro', type };
    const content = view.wiki_tab?.content;
    if (view.blocked || typeof content !== 'string' || !content.trim()) {
      return { ok: false, code: 'no-content', type };
    }
    const rhythms = (Array.isArray(view.strummings) ? view.strummings : [])
      .map((s) => ({
        part: text(s.part),
        denominator: toInt(s.denuminator ?? s.denominator) || 8, // "denuminator" é a grafia do site
        bpm: toInt(s.bpm),
        triplet: Boolean(Number(s.is_triplet)),
        strokes: (Array.isArray(s.measures) ? s.measures : []).map((m) => toInt(m?.measure ?? m)),
      }))
      .filter((s) => s.strokes.length);
    return {
      ok: true,
      method: 'dados',
      song: {
        title: text(tab.song_name),
        artist: text(tab.artist_name),
        tabAuthor: /^unregistered$/i.test(tab.username) ? '' : text(tab.username), // conta apagada
        sourceUrl: pageUrl,
        type,
        content: text(content),
        capo: toInt(meta.capo),
        tuning: text(meta.tuning?.value),
        tuningName: text(meta.tuning?.name),
        key: text(meta.tonality || tab.tonality_name),
        difficulty: text(view.ug_difficulty || meta.difficulty || tab.difficulty),
        notes: text(tab.version_description).trim(),
        rhythms,
      },
    };
  }

  // Plano B: só o texto visível. Ritmo e notas não são lidos aqui.
  function fromVisible(doc, pageUrl) {
    const pre = [...doc.querySelectorAll('pre')]
      .map((el) => el.textContent || '')
      .sort((a, b) => b.length - a.length)[0];
    if (!pre || pre.trim().length < 40) return null;
    const heading = (doc.querySelector('h1')?.textContent || '').trim();
    const m = heading.match(/^(.*?)\s+(chords|tabs?|bass tabs?|ukulele(?: chords)?|drum tabs?|pro|official|power)\b.*?\s+by\s+(.*)$/i);
    if (m && REJECTED_TYPES.test(m[2])) return { ok: false, code: 'pro', type: m[2] };
    return {
      ok: true,
      method: 'texto',
      song: {
        title: m ? m[1] : heading, artist: m ? m[3] : '', tabAuthor: '', sourceUrl: pageUrl,
        type: m ? m[2] : '', content: pre, capo: 0, tuning: '', tuningName: '', key: '',
        difficulty: '', notes: '', rhythms: [],
      },
    };
  }

  function extract(doc, pageUrl, pageData, allowVisible = true) {
    const url = String(pageUrl).split(/[?#]/)[0];
    const data = readStore(doc) || (pageData?.tab ? pageData : null);
    if (data) {
      const result = fromData(data, doc, url);
      if (result.ok || result.code === 'pro') return result;
    }
    return (allowVisible && fromVisible(doc, url)) || { ok: false, code: 'not-found' };
  }

  // Resumo sem letra nem acordes, para descobrir o que mudou no site.
  function diagnose(result) {
    if (!result.ok) return { encontrado: false, motivo: result.code, tipo: result.type || null };
    const s = result.song;
    return {
      encontrado: true,
      metodo: result.method,
      tipo: s.type || null,
      titulo: Boolean(s.title),
      artista: Boolean(s.artist),
      autorDaCifra: Boolean(s.tabAuthor),
      linhas: s.content.split('\n').length,
      acordesMarcados: (s.content.match(/\[ch\]/g) || []).length,
      capo: s.capo,
      afinacao: s.tuning || null,
      tom: s.key || null,
      dificuldade: s.difficulty || null,
      notasDoAutor: s.notes.length ? `${s.notes.length} caracteres` : null,
      ritmos: s.rhythms.map((r) => ({
        parte: r.part, bpm: r.bpm, divisao: r.denominator, tercina: r.triplet,
        codigos: [...new Set(r.strokes)],
      })),
    };
  }

  globalThis.CifrasExtractor = { extract, diagnose };
})();
