import { createInterface } from 'node:readline';
import { predict } from '../ml/index.js';
import { extractFeatures } from '../features/index.js';
import { userInfo } from 'node:os';

const GHOST = `
   ██████╗ ██╗  ██╗ ██████╗ ███████╗████████╗
  ██╔════╝ ██║  ██║██╔═══██╗██╔════╝╚══██╔══╝
  ██║  ███╗███████║██║   ██║███████╗   ██║
  ██║   ██║██╔══██║██║   ██║╚════██║   ██║
  ╚██████╔╝██║  ██║╚██████╔╝███████║   ██║
   ╚═════╝ ╚═╝  ╚═╝ ╚═════╝╚══════╝   ╚═╝
`;

const PHRASES = [
  'the quick brown fox jumps over',
  'pack my box with five dozen jugs',
  'how vexingly quick daft zebras jump',
  'sphinx of black quartz judge my vow',
  'the five boxing wizards jump quickly',
  'crazy frederick bought many very exquisite opal jewels',
];

function randomPhrase() {
  return PHRASES[Math.floor(Math.random() * PHRASES.length)];
}

/**
 * Show the lock screen and wait for the owner to authenticate.
 * @param {object} options
 * @param {number} options.unlockThreshold - Confidence needed to unlock (0-100)
 * @param {function} options.onUnlock - Called when successfully unlocked
 */
export async function showLockScreen({ unlockThreshold = 70, onUnlock }) {
  const username = userInfo().username;

  // Switch to alternate screen buffer
  process.stdout.write('\x1b[?1049h'); // enter alternate screen
  process.stdout.write('\x1b[?25l');   // hide cursor
  process.stdout.write('\x1b[2J');     // clear screen
  process.stdout.write('\x1b[H');      // move to top

  // Trap signals
  const signals = ['SIGINT', 'SIGTSTP', 'SIGQUIT'];
  const handlers = {};
  for (const sig of signals) {
    handlers[sig] = () => {}; // swallow
    process.on(sig, handlers[sig]);
  }

  function render(message = '') {
    process.stdout.write('\x1b[2J\x1b[H');
    const cols = process.stdout.columns || 80;
    const rows = process.stdout.rows || 24;

    const lines = [
      '',
      GHOST,
      '',
      `  \x1b[1;31m👻 I know you're not ${username}.\x1b[0m`,
      '',
      '  \x1b[2mTerminal locked. Owner must authenticate to continue.\x1b[0m',
      '',
      '  \x1b[36mType the phrase below to prove your identity:\x1b[0m',
      '',
    ];

    for (const line of lines) {
      process.stdout.write(line + '\n');
    }

    if (message) {
      process.stdout.write(`\n  ${message}\n`);
    }
  }

  const phrase = randomPhrase();

  return new Promise((resolve) => {
    let attempts = 0;

    function promptUser() {
      render();
      process.stdout.write(`  \x1b[1;33m"${phrase}"\x1b[0m\n\n`);
      process.stdout.write('  \x1b[?25h'); // show cursor
      process.stdout.write('  > ');

      // Collect key events for biometric verification
      const keyEvents = [];
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: false,
      });

      // Set raw mode to capture timing
      if (process.stdin.isTTY) {
        process.stdin.setRawMode(true);
      }

      let typed = '';
      const startTime = Date.now();

      function onData(chunk) {
        const char = chunk.toString();
        const now = Date.now();

        for (const c of char) {
          const code = c.charCodeAt(0);

          if (code === 3) return; // Ctrl+C — swallow
          if (code === 26) return; // Ctrl+Z — swallow

          if (code === 13 || code === 10) {
            // Enter pressed — verify
            process.stdin.removeListener('data', onData);
            if (process.stdin.isTTY) {
              process.stdin.setRawMode(false);
            }
            rl.close();
            verify(typed);
            return;
          }

          if (code === 127 || code === 8) {
            // Backspace
            if (typed.length > 0) {
              typed = typed.slice(0, -1);
              keyEvents.push({ type: 'down', keyCode: 51, ts: now });
              keyEvents.push({ type: 'up', keyCode: 51, ts: now + 20 });
              process.stdout.write('\b \b');
            }
            return;
          }

          typed += c;
          keyEvents.push({ type: 'down', keyCode: code, ts: now });
          keyEvents.push({ type: 'up', keyCode: code, ts: now + 50 + Math.random() * 30 });
          process.stdout.write(c);
        }
      }

      process.stdin.on('data', onData);

      async function verify(input) {
        attempts++;
        process.stdout.write('\n\n');

        // Extract features from the typed phrase
        if (keyEvents.length >= 10) {
          try {
            const features = extractFeatures(keyEvents);
            const result = await predict(features);

            if (result.confidence >= unlockThreshold) {
              // Authenticated!
              cleanup();
              render(`\x1b[1;32m✓ Identity confirmed. Welcome back, ${username}.\x1b[0m`);
              setTimeout(() => {
                // Restore terminal
                process.stdout.write('\x1b[?1049l'); // exit alternate screen
                process.stdout.write('\x1b[?25h');   // show cursor
                resolve(true);
                if (onUnlock) onUnlock();
              }, 1500);
              return;
            }

            render(`\x1b[1;31m✗ Confidence: ${result.confidence.toFixed(0)}% (need ${unlockThreshold}%). Try again.\x1b[0m`);
          } catch {
            render('\x1b[1;31m✗ Verification error. Try again.\x1b[0m');
          }
        } else {
          render('\x1b[1;31m✗ Not enough keystrokes. Type the full phrase.\x1b[0m');
        }

        if (attempts >= 3) {
          render(`\x1b[2mToo many attempts. Use system password or kill from another terminal.\x1b[0m`);
        }

        // Re-prompt
        setTimeout(promptUser, 1000);
      }
    }

    function cleanup() {
      for (const sig of signals) {
        process.removeListener(sig, handlers[sig]);
      }
    }

    promptUser();
  });
}
