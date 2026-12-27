// Rolagem automática suave, com velocidade de 1 a 20.
export function createScroller(el, onChange) {
  let speed = 5, frame = 0, last = 0, carry = 0, lock = null;
  const running = () => frame !== 0;

  async function keepAwake(on) {
    try {
      if (on) {
        const l = await navigator.wakeLock?.request('screen');
        if (running()) lock = l; else l?.release();
      } else { lock?.release(); lock = null; }
    } catch { /* sem suporte: a tela segue a configuração do sistema */ }
  }

  function step(now) {
    carry += (Math.min(now - last, 100) / 1000) * speed * 4; // px por segundo
    last = now;
    const px = Math.floor(carry);
    if (px) { el.scrollTop += px; carry -= px; }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return stop();
    frame = requestAnimationFrame(step);
  }

  function start() {
    if (running()) return;
    last = performance.now();
    carry = 0;
    frame = requestAnimationFrame(step);
    keepAwake(true);
    onChange();
  }

  function stop() {
    if (!running()) return;
    cancelAnimationFrame(frame);
    frame = 0;
    keepAwake(false);
    onChange();
  }

  return {
    toggle: () => (running() ? stop() : start()),
    stop,
    running,
    get speed() { return speed; },
    set speed(v) { speed = Math.min(20, Math.max(1, v)); onChange(); },
  };
}
