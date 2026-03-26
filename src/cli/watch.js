import { KeyCapture } from '../capture/index.js';
import { SlidingWindow } from '../features/window.js';
import { predict, modelExists } from '../ml/index.js';
import { showLockScreen } from '../lockscreen/index.js';
import { loadConfig, CONFIG_DIR } from './config.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { userInfo } from 'node:os';
import { execFileSync } from 'node:child_process';

// Shared state file for `ghosttype status --follow`
const STATE_PATH = join(CONFIG_DIR, 'state.json');

function writeState(state) {
  try {
    writeFileSync(STATE_PATH, JSON.stringify(state));
  } catch { /* ignore */ }
}

async function fireWebhook(url, data) {
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  } catch { /* non-blocking */ }
}

function logIncident(confidence, windowCount) {
  const dir = join(CONFIG_DIR, 'incidents');
  mkdirSync(dir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const incident = {
    timestamp: new Date().toISOString(),
    confidence,
    windowCount,
    username: userInfo().username,
    hostname: execFileSync('hostname', { encoding: 'utf-8' }).trim(),
  };
  writeFileSync(join(dir, `incident-${ts}.json`), JSON.stringify(incident, null, 2));
}

export async function watch() {
  if (!modelExists()) {
    console.error('\x1b[31mNo typing profile found.\x1b[0m');
    console.error('Run \x1b[1mghosttype enroll\x1b[0m first to train your typing profile.');
    process.exit(1);
  }

  const config = loadConfig();
  const lockoutThreshold = config.lockout_threshold;
  const unlockThreshold = config.unlock_threshold;

  console.log('\n\x1b[1m👻 ghosttype watching...\x1b[0m');
  console.log(`\x1b[2mSensitivity: ${config.sensitivity} | Lockout: <${lockoutThreshold}% | Unlock: >${unlockThreshold}%\x1b[0m`);
  console.log('\x1b[2mUse ghosttype status --follow in another pane to see live scores.\x1b[0m\n');

  const capture = new KeyCapture();
  try {
    await capture.start();
  } catch (err) {
    if (err.message.includes('Accessibility')) {
      console.error('\x1b[31mAccessibility permission required.\x1b[0m');
      console.error('Open System Settings > Privacy & Security > Accessibility');
      try {
        execFileSync('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility']);
      } catch { /* ignore */ }
      process.exit(1);
    }
    throw err;
  }

  let consecutiveLow = 0;
  let windowCount = 0;
  let locked = false;
  let lastConfidence = 100;
  const LOCKOUT_WINDOWS = 3; // consecutive low-confidence windows to trigger

  const window = new SlidingWindow(async (features, keyCount) => {
    if (locked) return;

    windowCount++;
    try {
      const result = await predict(features);
      lastConfidence = result.confidence;

      writeState({
        confidence: result.confidence,
        is_owner: result.is_owner,
        windows: windowCount,
        keys: keyCount,
        timestamp: Date.now(),
        locked: false,
      });

      if (result.confidence < lockoutThreshold) {
        consecutiveLow++;
      } else {
        consecutiveLow = 0;
      }

      // Trigger lockout
      if (consecutiveLow >= LOCKOUT_WINDOWS) {
        locked = true;
        consecutiveLow = 0;

        console.log(`\n\x1b[1;31m⚠ Intruder detected! Confidence: ${result.confidence.toFixed(0)}%\x1b[0m`);

        writeState({
          confidence: result.confidence,
          is_owner: false,
          windows: windowCount,
          keys: keyCount,
          timestamp: Date.now(),
          locked: true,
        });

        logIncident(result.confidence, windowCount);

        // Fire webhook if configured
        if (config.webhook_url) {
          fireWebhook(config.webhook_url, {
            text: `👻 Intruder detected on ${userInfo().username}'s machine! Confidence: ${result.confidence.toFixed(0)}%`,
            username: userInfo().username,
            confidence: result.confidence,
            timestamp: new Date().toISOString(),
          });
        }

        // macOS notification
        try {
          execFileSync('osascript', [
            '-e', `display notification "Confidence: ${result.confidence.toFixed(0)}% — Terminal locked" with title "👻 ghosttype" subtitle "Intruder detected!"`,
          ]);
        } catch { /* ignore */ }

        // Show lock screen
        capture.stop();
        await showLockScreen({
          unlockThreshold,
          onUnlock: () => {
            console.log('\n\x1b[1;32m👻 Welcome back.\x1b[0m Resuming monitoring...\n');
            locked = false;
            consecutiveLow = 0;
            // Restart capture
            capture.start().then(() => {
              window.reset();
            });
          },
        });
      }
    } catch (err) {
      // Prediction errors are non-fatal — skip this window
      if (process.env.GHOSTTYPE_DEBUG) {
        console.error(`\x1b[2mPrediction error: ${err.message}\x1b[0m`);
      }
    }
  });

  capture.on('key', (event) => {
    if (!locked) {
      window.push(event);
    }
  });

  capture.on('close', () => {
    if (!locked) {
      console.log('\n\x1b[2mKey capture stopped.\x1b[0m');
      process.exit(0);
    }
  });

  // Graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n\x1b[2m👻 ghosttype stopped.\x1b[0m');
    capture.stop();
    writeState({ confidence: 0, locked: false, timestamp: Date.now(), stopped: true });
    process.exit(0);
  });
}
