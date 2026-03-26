import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const CONFIG_DIR = join(homedir(), '.ghosttype');
const CONFIG_PATH = join(CONFIG_DIR, 'config.json');

const DEFAULTS = {
  sensitivity: 'medium',
  lockout_threshold: 50,
  unlock_threshold: 70,
  webhook_url: null,
};

const SENSITIVITY_MAP = {
  low: { lockout_threshold: 30, unlock_threshold: 50 },
  medium: { lockout_threshold: 50, unlock_threshold: 70 },
  high: { lockout_threshold: 70, unlock_threshold: 90 },
};

export function loadConfig() {
  try {
    const raw = readFileSync(CONFIG_PATH, 'utf-8');
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveConfig(config) {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
}

export function setSensitivity(level) {
  if (!SENSITIVITY_MAP[level]) {
    throw new Error(`Invalid sensitivity: ${level}. Use low, medium, or high.`);
  }
  const config = loadConfig();
  config.sensitivity = level;
  Object.assign(config, SENSITIVITY_MAP[level]);
  saveConfig(config);
  return config;
}

export function setWebhook(url) {
  const config = loadConfig();
  config.webhook_url = url || null;
  saveConfig(config);
  return config;
}

export { CONFIG_DIR };
