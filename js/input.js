// ============================================================
// input.js  —  Keyboard, pointer and touch-deck input
// ============================================================

const INPUT = (() => {
  const keys = new Set();
  const held = new Set();
  const justPressed = new Set();
  let pointer = null;
  let pendingClicks = [];
  let longPresses = [];
  let frame = 0;
  let gesture = null;
  const canvas = document.getElementById('game-canvas');
  const deck = document.getElementById('touch-deck');
  const gameContainer = canvas.parentElement;
  const width = 900, height = 620;
  const coarse = window.matchMedia('(pointer: coarse)');
  let sawTouch = false;
  let touchMode = coarse.matches;

  function syncDeck() {
    deck.hidden = !coarse.matches && !sawTouch;
    if (!sawTouch) touchMode = coarse.matches;
  }

  function press(k) { justPressed.add(k); }
  function hold(k, down) {
    if (down) {
      if (!held.has(k)) press(k);
      held.add(k);
    } else held.delete(k);
  }

  window.addEventListener('keydown', e => {
    if (e.target?.closest?.('dialog, button, input')) return;
    const k = e.key;
    if (!keys.has(k)) press(k);
    keys.add(k);
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(k) ||
        (k === 'Tab' && ['WORLD', 'BATTLE'].includes(gameContainer.dataset.state) && e.target === document.body) ||
        (['F5', 'F9'].includes(k) && gameContainer.dataset.state === 'BATTLE' && !touchMode)) e.preventDefault();
  });
  window.addEventListener('keyup', e => keys.delete(e.key));

  function position(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * width / rect.width,
      y: (e.clientY - rect.top) * height / rect.height,
    };
  }

  window.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') {
      sawTouch = touchMode = true;
      syncDeck();
    } else if (e.pointerType === 'mouse') touchMode = false;
  }, true);
  window.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) touchMode = false;
  }, true);
  coarse.addEventListener('change', syncDeck);
  document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
  syncDeck();

  function cancelGesture() {
    if (gesture) clearTimeout(gesture.timer);
    gesture = null;
  }

  canvas.addEventListener('pointermove', e => {
    pointer = position(e);
    if (gesture?.id === e.pointerId &&
        Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 10) {
      gesture.moved = true;
      clearTimeout(gesture.timer);
    }
  });
  canvas.addEventListener('pointerleave', () => { pointer = null; });
  canvas.addEventListener('contextmenu', e => { if (touchMode) e.preventDefault(); });
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || gesture) return;
    pointer = position(e);
    const tap = gesture = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      touch: e.pointerType === 'touch', moved: false, long: false, point: pointer,
    };
    canvas.setPointerCapture(e.pointerId);
    if (tap.touch) {
      tap.timer = setTimeout(() => {
        tap.long = true;
        longPresses.push({ ...tap.point, frame });
      }, 400);
    }
  });
  canvas.addEventListener('pointerup', e => {
    if (gesture?.id !== e.pointerId) return;
    const pos = position(e);
    if (!gesture.long && (!gesture.touch || !gesture.moved) &&
        pos.x >= 0 && pos.y >= 0 && pos.x < width && pos.y < height) {
      pendingClicks.push({ ...pos, frame });
    }
    cancelGesture();
  });
  for (const event of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(event, e => {
      if (gesture?.id === e.pointerId) cancelGesture();
    });
  }

  for (const button of deck.querySelectorAll('button[data-key]')) {
    const key = button.dataset.key;
    button.addEventListener('pointerdown', e => e.preventDefault());
    if (key.startsWith('Arrow')) {
      button.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        button.setPointerCapture(e.pointerId);
        button.classList.add('is-held');
        hold(key, true);
      });
      function release() {
        button.classList.remove('is-held');
        hold(key, false);
      }
      for (const event of ['pointerup', 'pointerleave', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(event, release);
      }
      button.addEventListener('pointermove', e => {
        if (!button.hasPointerCapture(e.pointerId)) return;
        const rect = button.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
          release();
          button.releasePointerCapture(e.pointerId);
        }
      });
      button.addEventListener('click', e => { if (e.detail === 0) press(key); });
    } else {
      button.addEventListener('click', () => press(button.dataset.key));
    }
  }

  function clearClicks() {
    pendingClicks = [];
    longPresses = [];
    cancelGesture();
  }

  function reset() {
    keys.clear();
    held.clear();
    justPressed.clear();
    for (const button of deck.querySelectorAll('.is-held')) button.classList.remove('is-held');
    clearClicks();
    pointer = null;
  }
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', reset);

  function flush() {
    justPressed.clear();
    frame++;
    pendingClicks = pendingClicks.filter(click => click.frame >= frame);
    longPresses = longPresses.filter(click => click.frame >= frame);
  }

  return {
    press, hold, flush, clearClicks, reset,
    wasPressed: k => justPressed.has(k),
    isDown: k => keys.has(k) || held.has(k),
    hasKeyInput: () => keys.size > 0 || held.size > 0 || justPressed.size > 0,
    consumeClick: () => pendingClicks.shift() || null,
    peekClick: () => pendingClicks[0] || null,
    consumeLongPress: () => longPresses.shift() || null,
    getMousePos: () => pointer,
    didAdvance: () => justPressed.has('Enter') || justPressed.has(' '),
    isTouch: () => touchMode,
    hitSlop: (scale = 1) => touchMode ? 10 * scale : 0,
  };
})();
