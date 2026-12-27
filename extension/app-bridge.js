// Roda só dentro do app Cifras e leva os pedidos dele até a extensão.
(() => {
  const send = (msg) => window.postMessage({ source: 'cifras-ext', ...msg }, location.origin);

  async function ask(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      return { ok: false, code: 'reload' }; // extensão atualizada com o app aberto
    }
  }

  async function deliverPending() {
    const result = await ask({ type: 'take-pending' });
    if (result?.ok) send({ type: 'pushed', result });
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (msg?.source !== 'cifras-app') return;
    if (msg.type === 'hello') {
      send({ type: 'ready' });
      deliverPending();
    }
    if (msg.type === 'import') {
      send({ type: 'result', id: msg.id, result: await ask({ type: 'import', url: String(msg.url) }) });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'pending') deliverPending();
  });
})();
