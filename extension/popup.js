const $ = (id) => document.getElementById(id);
const MESSAGES = {
  'bad-link': 'Abra a página de uma cifra em tabs.ultimate-guitar.com e tente de novo.',
  pro: 'Esta versão é Pro/Official. O Cifras só lê cifras de texto.',
  'not-found': 'Não encontrei a cifra nesta página. Use o Diagnóstico para ver o que faltou.',
};
const say = (text) => { $('status').textContent = text; $('status').hidden = false; };

$('save').addEventListener('click', async () => {
  $('save').disabled = true;
  say('Lendo a cifra…');
  const r = await chrome.runtime.sendMessage({ type: 'save-active' });
  if (r?.ok) return window.close();
  $('save').disabled = false;
  say(MESSAGES[r?.code] || `Não consegui ler a página. ${r?.detail || ''}`);
});

$('diagnose').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'diagnose' });
  if (r?.motivo === 'bad-link') return say(MESSAGES['bad-link']);
  $('report').textContent = JSON.stringify(r, null, 2);
  $('report').hidden = $('copy').hidden = false;
});

$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('report').textContent);
  $('copy').textContent = 'Copiado';
});
