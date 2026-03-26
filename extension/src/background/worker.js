// Background service worker: manages state, runs ML inference, coordinates lock/unlock.

// Use absolute URLs to avoid path resolution ambiguity in MV3 service workers
try {
  importScripts(
    chrome.runtime.getURL('src/features/extract.js'),
    chrome.runtime.getURL('src/ml/forest.js')
  );
  console.log('[ghosttype] Scripts loaded, GhostForest:', typeof GhostForest, 'GhostFeatures:', typeof GhostFeatures);
} catch (e) {
  console.error('[ghosttype] Failed to import scripts:', e);
}

const WINDOW_SIZE = 30;  // key-down events per window
const STRIDE = 10;       // new inference every N key-downs
const LOCKOUT_WINDOWS = 6; // consecutive low-confidence windows to trigger lock

let state = {
  enrolled: false,
  watching: false,
  locked: false,
  confidence: 100,
  windowCount: 0,
  consecutiveLow: 0,
  lockoutThreshold: 50,
  unlockThreshold: 70,
  username: 'user',
};

let model = null;
let allEvents = [];
let downCount = 0;
let lastInferenceAt = 0;

// Load saved model and state on startup (and after service worker restarts)
function loadFromStorage() {
  chrome.storage.local.get(['ghosttype_model', 'ghosttype_state'], (data) => {
    if (data.ghosttype_model) {
      try {
        model = GhostForest.IsolationForest.fromJSON(data.ghosttype_model);
        state.enrolled = true;
        console.log('[ghosttype] Model loaded from storage');
      } catch (e) {
        console.error('[ghosttype] Failed to load model:', e);
      }
    } else {
      console.log('[ghosttype] No model in storage');
    }
    if (data.ghosttype_state) {
      state.username = data.ghosttype_state.username || 'user';
      state.enrolled = data.ghosttype_state.enrolled || state.enrolled;
      state.lockoutThreshold = data.ghosttype_state.lockoutThreshold || 50;
      state.unlockThreshold = data.ghosttype_state.unlockThreshold || 70;
      state.watching = data.ghosttype_state.watching || false;
    }
    console.log('[ghosttype] State after load:', JSON.stringify({ enrolled: state.enrolled, watching: state.watching, modelLoaded: !!model }));
  });
}
loadFromStorage();

// Re-inject content script into all existing tabs on startup
// (needed after extension reload — old content scripts lose chrome.runtime access)
chrome.tabs.query({}, (tabs) => {
  for (const tab of tabs) {
    if (tab.url && (tab.url.startsWith('http://') || tab.url.startsWith('https://'))) {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['src/content/capture.js'],
      }).catch(() => {}); // ignore tabs we can't inject into
    }
  }
});

// Handle messages from content scripts and popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {
    case 'KEY_EVENTS':
      if (state.watching && !state.locked) {
        if (model) {
          handleWatchEvents(msg.events);
        } else if (state.enrolled) {
          console.warn('[ghosttype] Events arrived but model is null, reloading...');
          loadFromStorage();
        }
      }
      break;

    case 'PING':
      sendResponse({ ok: true, watching: state.watching, modelLoaded: !!model, enrolled: state.enrolled, downCount });
      break;

    case 'GET_STATE':
      sendResponse({ ...state, modelLoaded: !!model });
      break;

    case 'RELOAD_MODEL':
      loadFromStorage();
      sendResponse({ ok: true });
      break;

    case 'START_WATCH':
      state.watching = true;
      state.locked = false;
      state.consecutiveLow = 0;
      state.confidence = 100;
      state.windowCount = 0;
      allEvents = [];
      downCount = 0;
      lastInferenceAt = 0;
      saveState();
      sendResponse({ ok: true });
      break;

    case 'STOP_WATCH':
      state.watching = false;
      if (state.locked) {
        state.locked = false;
        state.consecutiveLow = 0;
        // Unlock all tabs
        chrome.tabs.query({}, (tabs) => {
          for (const tab of tabs) {
            chrome.tabs.sendMessage(tab.id, { type: 'UNLOCK' }).catch(() => {});
          }
        });
      }
      saveState();
      sendResponse({ ok: true });
      break;

    case 'UNLOCK_ATTEMPT':
      handleUnlockAttempt(msg.events, sendResponse);
      return true; // async response

    case 'SET_CONFIG':
      if (msg.lockoutThreshold) state.lockoutThreshold = msg.lockoutThreshold;
      if (msg.unlockThreshold) state.unlockThreshold = msg.unlockThreshold;
      if (msg.username) state.username = msg.username;
      saveState();
      sendResponse({ ok: true });
      break;
  }
});

function saveState() {
  chrome.storage.local.set({
    ghosttype_state: {
      username: state.username,
      enrolled: state.enrolled,
      lockoutThreshold: state.lockoutThreshold,
      unlockThreshold: state.unlockThreshold,
      watching: state.watching,
    }
  });
}

// --- Watch ---

function handleWatchEvents(events) {
  allEvents.push(...events);

  for (const e of events) {
    if (e.type === 'down') downCount++;
  }

  // Trim old events
  if (allEvents.length > WINDOW_SIZE * 8) {
    allEvents = allEvents.slice(-WINDOW_SIZE * 6);
  }

  // Run inference on sliding windows
  if (downCount >= WINDOW_SIZE && downCount - lastInferenceAt >= STRIDE) {
    lastInferenceAt = downCount;
    runInference();
  }
}

function runInference() {
  const downs = allEvents.filter(e => e.type === 'down');
  const recentDowns = downs.slice(-WINDOW_SIZE);
  if (recentDowns.length < WINDOW_SIZE) return;

  const windowStart = recentDowns[0].ts;
  const windowEnd = recentDowns[recentDowns.length - 1].ts + 500;
  const windowEvents = allEvents.filter(e => e.ts >= windowStart && e.ts <= windowEnd);

  const features = GhostFeatures.extractFeatures(windowEvents);
  const confidence = model.confidence(features);
  const isOwner = model.predict(features) === 1;

  state.confidence = confidence;
  state.windowCount++;

  if (confidence < state.lockoutThreshold) {
    state.consecutiveLow++;
  } else {
    state.consecutiveLow = 0;
  }

  // Trigger lockout
  if (state.consecutiveLow >= LOCKOUT_WINDOWS && !state.locked) {
    state.locked = true;
    state.consecutiveLow = 0;
    triggerLock(confidence);
  }
}

function triggerLock(confidence) {
  // Send lock to all tabs
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, {
        type: 'LOCK',
        username: state.username,
        confidence,
      }).catch(() => {});
    }
  });

  // Show notification
  chrome.notifications.create('ghosttype-lock', {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: '👻 ghosttype',
    message: `Intruder detected! Confidence: ${Math.round(confidence)}%. Browser locked.`,
    priority: 2,
  });
}

function handleUnlockAttempt(events, sendResponse) {
  if (!model || events.length < 10) {
    sendResponse({ unlocked: false, confidence: 0 });
    return;
  }

  const features = GhostFeatures.extractFeatures(events);
  const confidence = model.confidence(features);

  if (confidence >= state.unlockThreshold) {
    state.locked = false;
    state.consecutiveLow = 0;
    state.confidence = confidence;
    allEvents = [];
    downCount = 0;
    lastInferenceAt = 0;

    // Unlock all tabs
    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs) {
        chrome.tabs.sendMessage(tab.id, { type: 'UNLOCK' }).catch(() => {});
      }
    });

    sendResponse({ unlocked: true, confidence });
  } else {
    sendResponse({ unlocked: false, confidence });
  }
}
