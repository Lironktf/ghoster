const $ = (sel) => document.querySelector(sel);

const views = {
  enroll: $('#view-enroll'),
  enrolling: $('#view-enrolling'),
  dashboard: $('#view-dashboard'),
};

function showView(name) {
  for (const [key, el] of Object.entries(views)) {
    el.classList.toggle('hidden', key !== name);
  }
}

// --- Enrollment state (lives in popup, not background) ---
const WINDOW_SIZE = 30;
const STRIDE = 15;
const MIN_WINDOWS = 50;

let enrollEvents = [];
let enrollWindows = [];
let enrollDownCount = 0;

function handleEnrollKey(e) {
  const ts = performance.now() + performance.timeOrigin;
  const type = e.type === 'keydown' ? 'down' : 'up';
  enrollEvents.push({ type, code: e.code, ts });

  if (type === 'down') {
    enrollDownCount++;
    $('#key-count').textContent = enrollDownCount;

    // Extract windows
    if (enrollDownCount >= WINDOW_SIZE && enrollDownCount % STRIDE === 0) {
      const downs = enrollEvents.filter(ev => ev.type === 'down');
      const recentDowns = downs.slice(-WINDOW_SIZE);
      const windowStart = recentDowns[0].ts;
      const windowEnd = recentDowns[recentDowns.length - 1].ts + 500;
      const windowEvents = enrollEvents.filter(ev => ev.ts >= windowStart && ev.ts <= windowEnd);
      const features = GhostFeatures.extractFeatures(windowEvents);
      enrollWindows.push(features);

      // Update UI
      const count = enrollWindows.length;
      $('#window-count-enroll').textContent = count;
      $('#enroll-windows').textContent = `${count} / ${MIN_WINDOWS}`;
      const pct = Math.min(100, Math.round((count / MIN_WINDOWS) * 100));
      $('#enroll-progress').style.width = `${pct}%`;

      if (count >= MIN_WINDOWS) {
        $('#enroll-progress').style.background = '#44ff44';
        $('#btn-finish-enroll').disabled = false;
        $('#btn-finish-enroll').classList.add('primary');
      }
    }
  }
}

function trainAndSave() {
  const msg = $('#enrolling-message');

  if (enrollWindows.length < 5) {
    msg.textContent = `Need more typing. Got ${enrollWindows.length} windows, need at least 5.`;
    msg.className = 'message error';
    msg.classList.remove('hidden');
    return;
  }

  msg.textContent = 'Training model...';
  msg.className = 'message info';
  msg.classList.remove('hidden');

  // Train Isolation Forest in the popup (pure JS, no Python)
  const model = new GhostForest.IsolationForest({
    nEstimators: 200,
    maxSamples: Math.min(256, enrollWindows.length),
    contamination: 0.10,
  });
  model.fit(enrollWindows);

  // Validate on training data
  let ownerCount = 0;
  for (const w of enrollWindows) {
    if (model.predict(w) === 1) ownerCount++;
  }
  const selfAccuracy = Math.round((ownerCount / enrollWindows.length) * 100);

  // Save model + state to chrome.storage (persists across service worker restarts)
  const username = $('#username-input')?.value?.trim() || 'user';
  chrome.storage.local.set({
    ghosttype_model: model.toJSON(),
    ghosttype_state: {
      username,
      enrolled: true,
      watching: false,
      lockoutThreshold: 50,
      unlockThreshold: 70,
    },
  }, () => {
    msg.textContent = `Enrolled! ${enrollWindows.length} windows, ${selfAccuracy}% self-accuracy.`;
    msg.className = 'message success';
    msg.classList.remove('hidden');

    // Clean up
    enrollEvents = [];
    enrollWindows = [];
    enrollDownCount = 0;

    // Tell background worker to reload model
    chrome.runtime.sendMessage({ type: 'RELOAD_MODEL' });

    setTimeout(refreshState, 1500);
  });
}

// --- Dashboard ---

function updateConfidenceDisplay(confidence) {
  const val = $('#confidence-value');
  const bar = $('#confidence-bar-fill');
  const pct = Math.round(confidence);
  val.textContent = `${pct}%`;

  let color;
  if (pct >= 80) { color = '#44ff44'; val.className = 'status-value green'; }
  else if (pct >= 50) { color = '#ffaa00'; val.className = 'status-value yellow'; }
  else { color = '#ff4444'; val.className = 'status-value red'; }

  bar.style.width = `${pct}%`;
  bar.style.background = color;
}

function refreshState() {
  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
    if (chrome.runtime.lastError || !state) {
      // Background might not be ready — check storage directly
      chrome.storage.local.get(['ghosttype_state'], (data) => {
        if (data.ghosttype_state?.enrolled) {
          showView('dashboard');
        } else {
          showView('enroll');
        }
      });
      return;
    }

    if (!state.enrolled) {
      showView('enroll');
      return;
    }

    showView('dashboard');

    const watchStatus = $('#watch-status');
    const btn = $('#btn-toggle-watch');

    if (state.locked) {
      watchStatus.textContent = 'LOCKED';
      watchStatus.className = 'status-value red';
      btn.textContent = 'Emergency Unlock';
      btn.className = 'button danger';
      btn.disabled = false;
    } else if (state.watching) {
      watchStatus.textContent = 'Watching';
      watchStatus.className = 'status-value green';
      btn.textContent = 'Stop Watching';
      btn.className = 'button danger';
      btn.disabled = false;
    } else {
      watchStatus.textContent = 'Idle';
      watchStatus.className = 'status-value gray';
      btn.textContent = 'Start Watching';
      btn.className = 'button primary';
      btn.disabled = false;
    }

    updateConfidenceDisplay(state.confidence);
    $('#window-count').textContent = state.windowCount;
  });
}

// --- Event Handlers ---

$('#btn-start-enroll').addEventListener('click', () => {
  showView('enrolling');
  enrollEvents = [];
  enrollWindows = [];
  enrollDownCount = 0;

  const area = $('#typing-area');
  area.value = '';
  area.addEventListener('keydown', handleEnrollKey);
  area.addEventListener('keyup', handleEnrollKey);
  area.focus();
});

$('#btn-finish-enroll').addEventListener('click', trainAndSave);

$('#btn-toggle-watch').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
    if (state && state.watching) {
      chrome.runtime.sendMessage({ type: 'STOP_WATCH' }, refreshState);
    } else {
      chrome.runtime.sendMessage({ type: 'START_WATCH' }, refreshState);
    }
  });
});

$('#btn-re-enroll').addEventListener('click', () => {
  showView('enroll');
});

// Auto-fill username from Chrome profile
chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' }, (info) => {
  if (info && info.email) {
    const name = info.email.split('@')[0];
    const input = $('#username-input');
    if (input && !input.value) {
      input.value = name;
    }
  }
});

// Refresh on open and poll while dashboard is visible
refreshState();
setInterval(() => {
  if (!views.dashboard.classList.contains('hidden')) {
    refreshState();
  }
}, 1000);
