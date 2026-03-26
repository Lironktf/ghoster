import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_DIR } from './config.js';

const STATE_PATH = join(CONFIG_DIR, 'state.json');

function readState() {
  try {
    return JSON.parse(readFileSync(STATE_PATH, 'utf-8'));
  } catch {
    return null;
  }
}

function formatConfidence(conf) {
  if (conf >= 80) return `\x1b[32m${conf.toFixed(0)}%\x1b[0m`; // green
  if (conf >= 50) return `\x1b[33m${conf.toFixed(0)}%\x1b[0m`; // yellow
  return `\x1b[31m${conf.toFixed(0)}%\x1b[0m`; // red
}

function renderLine(state) {
  if (!state) return 'ghosttype: \x1b[2mnot running\x1b[0m';
  if (state.stopped) return 'ghosttype: \x1b[2mstopped\x1b[0m';
  if (state.locked) return `ghosttype: \x1b[1;31m🔒 LOCKED — intruder detected\x1b[0m`;

  const age = (Date.now() - state.timestamp) / 1000;
  if (age > 10) return 'ghosttype: \x1b[2mno recent data\x1b[0m';

  const conf = formatConfidence(state.confidence);
  const elapsed = Math.floor(age);
  return `ghosttype: ${conf} you | windows: ${state.windows} | ${elapsed}s ago`;
}

export async function status({ follow = false } = {}) {
  if (!follow) {
    const state = readState();
    console.log(renderLine(state));
    return;
  }

  // --follow mode: poll and rewrite line
  console.log('\x1b[2m👻 ghosttype status (live) — Ctrl+C to exit\x1b[0m\n');

  const interval = setInterval(() => {
    const state = readState();
    process.stdout.write(`\r\x1b[K${renderLine(state)}`);
  }, 250);

  process.on('SIGINT', () => {
    clearInterval(interval);
    process.stdout.write('\n');
    process.exit(0);
  });
}
