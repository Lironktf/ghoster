// Content script: captures key timing on every page and sends to background worker.
// Privacy: only sends timing metadata (event code + timestamp), never the actual characters.

(() => {
  // Prevent duplicate injection after extension reload
  if (window.__ghosttype_active) return;
  window.__ghosttype_active = true;

  let events = [];
  const FLUSH_INTERVAL = 500; // ms

  function onKeyDown(e) {
    events.push({
      type: 'down',
      code: e.code,
      ts: performance.now() + performance.timeOrigin,
    });
  }

  function onKeyUp(e) {
    events.push({
      type: 'up',
      code: e.code,
      ts: performance.now() + performance.timeOrigin,
    });
  }

  function flush() {
    if (events.length === 0) return;
    const batch = events;
    events = [];
    chrome.runtime.sendMessage({ type: 'KEY_EVENTS', events: batch }).catch(() => {
      // Service worker not ready — events lost, but new ones will arrive
    });
  }

  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('keyup', onKeyUp, true);
  setInterval(flush, FLUSH_INTERVAL);

  // Listen for lock commands from background
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'LOCK') {
      showLockOverlay(msg.username, msg.confidence);
    } else if (msg.type === 'UNLOCK') {
      removeLockOverlay();
    }
  });

  // On init: remove any stale overlay from previous extension context,
  // then check if we should be locked
  const stale = document.getElementById('ghosttype-lock');
  if (stale) stale.remove();

  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
    if (state && state.locked) {
      showLockOverlay(state.username, state.confidence);
    }
  });

  let lockOverlay = null;

  function showLockOverlay(username, confidence) {
    if (lockOverlay) return;

    lockOverlay = document.createElement('div');
    lockOverlay.id = 'ghosttype-lock';
    lockOverlay.innerHTML = `
      <style>
        #ghosttype-lock {
          position: fixed !important;
          inset: 0 !important;
          z-index: 2147483647 !important;
          background: rgba(0, 0, 0, 0.95) !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          justify-content: center !important;
          font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace !important;
          color: white !important;
          cursor: not-allowed !important;
          backdrop-filter: blur(20px) !important;
        }
        #ghosttype-lock * {
          box-sizing: border-box !important;
        }
        .gt-ghost {
          font-size: 72px !important;
          margin-bottom: 24px !important;
          animation: gt-float 2s ease-in-out infinite !important;
        }
        @keyframes gt-float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-10px); }
        }
        .gt-title {
          font-size: 28px !important;
          font-weight: 700 !important;
          color: #ff4444 !important;
          margin-bottom: 12px !important;
        }
        .gt-subtitle {
          font-size: 16px !important;
          color: #888 !important;
          margin-bottom: 40px !important;
        }
        .gt-confidence {
          font-size: 14px !important;
          color: #555 !important;
          margin-bottom: 32px !important;
        }
        .gt-unlock-area {
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          gap: 12px !important;
        }
        .gt-unlock-label {
          font-size: 14px !important;
          color: #0af !important;
        }
        .gt-phrase {
          font-size: 18px !important;
          color: #ffaa00 !important;
          font-weight: 600 !important;
          padding: 12px 20px !important;
          border: 1px solid #333 !important;
          border-radius: 8px !important;
          background: rgba(255, 170, 0, 0.05) !important;
          margin-bottom: 8px !important;
        }
        .gt-input {
          width: 400px !important;
          padding: 12px 16px !important;
          font-size: 16px !important;
          font-family: inherit !important;
          background: #111 !important;
          border: 1px solid #333 !important;
          border-radius: 8px !important;
          color: white !important;
          outline: none !important;
        }
        .gt-input:focus {
          border-color: #0af !important;
        }
        .gt-status {
          margin-top: 16px !important;
          font-size: 14px !important;
          min-height: 20px !important;
        }
        .gt-error { color: #ff4444 !important; }
        .gt-success { color: #44ff44 !important; }
      </style>
      <div class="gt-ghost">👻</div>
      <div class="gt-title">I know you're not ${username}.</div>
      <div class="gt-subtitle">This browser session is locked.</div>
      <div class="gt-confidence">Confidence dropped to ${Math.round(confidence)}%</div>
      <div class="gt-unlock-area">
        <div class="gt-unlock-label">Type the phrase below to prove your identity:</div>
        <div class="gt-phrase" id="gt-phrase"></div>
        <input class="gt-input" id="gt-input" type="text" autocomplete="off" spellcheck="false" placeholder="Type here..." />
        <div class="gt-status" id="gt-status"></div>
      </div>
    `;

    document.documentElement.appendChild(lockOverlay);

    // Block all interaction except our input
    lockOverlay.addEventListener('keydown', (e) => e.stopPropagation(), true);
    lockOverlay.addEventListener('keyup', (e) => e.stopPropagation(), true);

    // Set phrase and focus input
    const phrases = [
      'the quick brown fox jumps over',
      'pack my gratt with five dozen packs',
      'big daddy liron is telling you to redo this shi',
      'you are such a quaint fella I must say',
    ];
    const phrase = phrases[Math.floor(Math.random() * phrases.length)];
    document.getElementById('gt-phrase').textContent = `"${phrase}"`;

    const input = document.getElementById('gt-input');
    const status = document.getElementById('gt-status');
    input.focus();

    // Capture typing events on the unlock input for verification
    const unlockEvents = [];
    input.addEventListener('keydown', (e) => {
      unlockEvents.push({ type: 'down', code: e.code, ts: performance.now() + performance.timeOrigin });
    });
    input.addEventListener('keyup', (e) => {
      unlockEvents.push({ type: 'up', code: e.code, ts: performance.now() + performance.timeOrigin });
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        // Send unlock attempt to background
        chrome.runtime.sendMessage({
          type: 'UNLOCK_ATTEMPT',
          events: unlockEvents,
          typed: input.value,
        }, (response) => {
          if (response && response.unlocked) {
            status.className = 'gt-status gt-success';
            status.textContent = `✓ Identity confirmed (${Math.round(response.confidence)}%). Welcome back.`;
            setTimeout(removeLockOverlay, 1200);
          } else {
            status.className = 'gt-status gt-error';
            status.textContent = `✗ Confidence: ${Math.round(response?.confidence || 0)}%. Not recognized. Try again.`;
            input.value = '';
            unlockEvents.length = 0;
          }
        });
      }
    });
  }

  function removeLockOverlay() {
    if (lockOverlay) {
      lockOverlay.remove();
      lockOverlay = null;
    }
  }
})();
