// Count foreground interaction in short intervals, without sending page content.
export function observeServiceTime(send: (baseline: boolean) => void) {
  let sampled = false;
  let interactedAt = performance.now();
  function sample() {
    if (document.visibilityState !== 'visible' || !document.hasFocus() ||
        performance.now() - interactedAt > 120_000) {
      sampled = false;
      return;
    }
    send(!sampled);
    sampled = true;
  }
  function resume() {
    sampled = false;
    if (document.visibilityState === 'visible' && document.hasFocus()) {
      interactedAt = performance.now();
      sample();
    }
  }
  function touch() { interactedAt = performance.now(); }

  sample();
  const interval = window.setInterval(sample, 30_000);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('focus', resume);
  window.addEventListener('pointerdown', touch, {passive:true});
  window.addEventListener('keydown', touch);
  return () => {
    window.clearInterval(interval);
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('focus', resume);
    window.removeEventListener('pointerdown', touch);
    window.removeEventListener('keydown', touch);
  };
}
