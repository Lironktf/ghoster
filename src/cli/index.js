#!/usr/bin/env node

import { enroll } from './enroll.js';
import { watch } from './watch.js';
import { status } from './status.js';
import { loadConfig, setSensitivity, setWebhook } from './config.js';

const args = process.argv.slice(2);
const command = args[0];

const HELP = `
  \x1b[1mghosttype\x1b[0m — your terminal knows when it's not you typing

  \x1b[2mUsage:\x1b[0m
    ghosttype enroll [--force]    Train on your typing pattern (~2 min)
    ghosttype watch               Monitor keystrokes and detect intruders
    ghosttype status [--follow]   Show current confidence score
    ghosttype config              Show current configuration
    ghosttype config sensitivity <low|medium|high>
    ghosttype config webhook <url>

  \x1b[2mHow it works:\x1b[0m
    1. Enroll: type naturally for ~2 minutes. ghosttype learns your rhythm.
    2. Watch: ghosttype monitors keystrokes in the background.
    3. If someone else types, the terminal locks with a spooky message.

  \x1b[2mPrivacy:\x1b[0m ghosttype never records what you type — only timing between keystrokes.
`;

async function main() {
  if (!command || command === '--help' || command === '-h') {
    console.log(HELP);
    process.exit(0);
  }

  switch (command) {
    case 'enroll': {
      const force = args.includes('--force');
      await enroll({ force });
      break;
    }
    case 'watch': {
      await watch();
      break;
    }
    case 'status': {
      const follow = args.includes('--follow');
      await status({ follow });
      break;
    }
    case 'config': {
      const subcommand = args[1];
      if (!subcommand) {
        const config = loadConfig();
        console.log('\x1b[1mghosttype config:\x1b[0m');
        for (const [key, val] of Object.entries(config)) {
          console.log(`  ${key}: ${val ?? '(not set)'}`);
        }
      } else if (subcommand === 'sensitivity') {
        const level = args[2];
        if (!level) {
          console.error('Usage: ghosttype config sensitivity <low|medium|high>');
          process.exit(1);
        }
        try {
          const config = setSensitivity(level);
          console.log(`Sensitivity set to ${level} (lockout: ${config.lockout_threshold}%, unlock: ${config.unlock_threshold}%)`);
        } catch (e) {
          console.error(e.message);
          process.exit(1);
        }
      } else if (subcommand === 'webhook') {
        const url = args[2];
        setWebhook(url);
        console.log(url ? `Webhook set to ${url}` : 'Webhook cleared');
      } else {
        console.error(`Unknown config option: ${subcommand}`);
        process.exit(1);
      }
      break;
    }
    default:
      console.error(`Unknown command: ${command}`);
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(`\x1b[31mError: ${err.message}\x1b[0m`);
  process.exit(1);
});
