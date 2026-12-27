// Endereços do app: definidos uma única vez, no manifest.json.
const APP_PATTERNS = chrome.runtime.getManifest().content_scripts[0].matches;
const APP_HOME = APP_PATTERNS.at(-1).replace(/\*$/, '');
const WAIT_MS = 25000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tabUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.hostname !== 'tabs.ultimate-guitar.com') return null;
    return u.pathname.startsWith('/tab/') ? u.origin + u.pathname : null;
  } catch {
    return null;
  }
}

const isApp = (url = '') => APP_PATTERNS.some((p) => url.startsWith(p.replace(/\*$/, '')));

async function readTab(tabId, allowVisible = true) {
  const target = { tabId };
  await chrome.scripting.executeScript({ target, files: ['ug-extractor.js'] });
  const [page] = await chrome.scripting.executeScript({
    target,
    world: 'MAIN',
    func: () => {
      try {
        const d = window.UGAPP?.store?.page?.data;
        return d?.tab ? JSON.parse(JSON.stringify({ tab: d.tab, tab_view: d.tab_view })) : null;
      } catch {
        return null;
      }
    },
  });
  const [out] = await chrome.scripting.executeScript({
    target,
    args: [page?.result ?? null, allowVisible],
    func: (data, visible) => globalThis.CifrasExtractor.extract(document, location.href, data, visible),
  });
  return out?.result ?? { ok: false, code: 'not-found' };
}

async function importLink(rawUrl) {
  const url = tabUrl(rawUrl);
  if (!url) return { ok: false, code: 'bad-link' };
  const tab = await chrome.tabs.create({ url, active: false });
  const start = Date.now();
  let result = { ok: false, code: 'not-found' };
  while (Date.now() - start < WAIT_MS) {
    await sleep(600);
    const now = await chrome.tabs.get(tab.id).catch(() => null);
    if (!now) return { ok: false, code: 'closed' };
    if (!tabUrl(now.url)) continue;
    // Nos primeiros segundos, espera os dados completos antes de aceitar só o texto.
    result = await readTab(tab.id, Date.now() - start > 8000).catch(() => result);
    if (result.ok || result.code === 'pro') break;
  }
  if (result.ok || result.code === 'pro') {
    await chrome.tabs.remove(tab.id).catch(() => {});
    return result;
  }
  // Login, captcha ou página diferente: mostra a aba e deixa a pessoa resolver.
  await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
  return { ok: false, code: 'needs-you' };
}

async function activeSongTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab && tabUrl(tab.url) ? tab : null;
}

async function saveActive() {
  const tab = await activeSongTab();
  if (!tab) return { ok: false, code: 'bad-link' };
  const result = await readTab(tab.id);
  if (!result.ok) return result;
  await chrome.storage.session.set({ pending: result });
  const [app] = await chrome.tabs.query({ url: APP_PATTERNS });
  if (app) {
    await chrome.tabs.sendMessage(app.id, { type: 'pending' }).catch(() => chrome.tabs.reload(app.id));
    await chrome.tabs.update(app.id, { active: true });
    await chrome.windows.update(app.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: APP_HOME });
  }
  return { ok: true };
}

async function diagnose() {
  const tab = await activeSongTab();
  if (!tab) return { encontrado: false, motivo: 'bad-link' };
  const result = await readTab(tab.id);
  const [out] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [result],
    func: (r) => globalThis.CifrasExtractor.diagnose(r),
  });
  return out.result;
}

async function takePending() {
  const { pending } = await chrome.storage.session.get('pending');
  await chrome.storage.session.remove('pending');
  return pending ?? null;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const fromApp = isApp(sender.url);
  const fromPopup = sender.url?.startsWith(chrome.runtime.getURL('popup.html'));
  let job = null;
  if (fromApp && msg.type === 'import') job = importLink(msg.url);
  if (fromApp && msg.type === 'take-pending') job = takePending();
  if (fromPopup && msg.type === 'save-active') job = saveActive();
  if (fromPopup && msg.type === 'diagnose') job = diagnose();
  if (!job) return false;
  job.then(reply, (e) => reply({ ok: false, code: 'error', detail: String(e?.message || e) }));
  return true;
});
