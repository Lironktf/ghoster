import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { KeyCapture } from '../capture/index.js';
import { extractFeatures } from '../features/index.js';
import { train } from '../ml/index.js';
import { CONFIG_DIR } from './config.js';

const PROMPTS = [
  "Type naturally — just write whatever comes to mind. Talk about your day, your thoughts, anything. We need about 2 minutes of your natural typing rhythm.",
  "the quick brown fox jumps over the lazy dog near the riverbank",
  "pack my box with five dozen liquor jugs and send them quickly",
  "how vexingly quick daft zebras jump over the lazy sleeping dogs",
  "the five boxing wizards jump quickly across the foggy bridge at dawn",
  "sphinx of black quartz judge my vow as we walk through the empty halls",
  "crazy frederick bought many very exquisite opal jewels for his wife",
  "we promptly judged antique ivory buckles for the next prize at the fair",
  "Now type some code-like text: const result = await fetchData(url, { method: 'POST' });",
  "if (user.isAdmin && !session.expired) { return Response.json({ ok: true }); }",
  "function calculateHash(input: string): Promise<Buffer> { return crypto.subtle.digest('SHA-256', encode(input)); }",
];

const MIN_WINDOWS = 15; // minimum feature windows to train
const WINDOW_SIZE = 20; // key-down events per window
const STRIDE = 5;

export async function enroll({ force = false } = {}) {
  // Check Python is available
  try {
    execFileSync('python3', ['--version'], { stdio: 'pipe' });
  } catch {
    console.error('\x1b[31mPython 3 is required for enrollment.\x1b[0m');
    console.error('Install it: https://python.org/downloads/');
    process.exit(1);
  }

  // Check Python deps
  try {
    execFileSync('python3', ['-c', 'import sklearn, numpy'], { stdio: 'pipe' });
  } catch {
    console.error('\x1b[31mPython dependencies missing.\x1b[0m');
    console.error('Install: pip3 install scikit-learn numpy');
    process.exit(1);
  }

  // Check existing model
  if (existsSync(join(CONFIG_DIR, 'model.pkl')) && !force) {
    console.error('\x1b[33mA typing profile already exists.\x1b[0m');
    console.error('Use --force to re-enroll: ghosttype enroll --force');
    process.exit(1);
  }

  mkdirSync(CONFIG_DIR, { recursive: true });

  console.log('\n\x1b[1m👻 ghosttype enrollment\x1b[0m\n');
  console.log('\x1b[2mghosttype will learn your unique typing rhythm.\x1b[0m');
  console.log('\x1b[2mIt never records what you type — only timing between keystrokes.\x1b[0m\n');

  // Start key capture
  const capture = new KeyCapture();
  try {
    await capture.start();
  } catch (err) {
    if (err.message.includes('Accessibility')) {
      console.error('\x1b[31mAccessibility permission required.\x1b[0m');
      console.error('ghosttype needs to see your typing rhythm — it never records what you type,');
      console.error('only when you press and release keys.\n');
      console.error('Opening System Settings...');
      try {
        execFileSync('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility']);
      } catch { /* ignore */ }
      console.error('\nAdd your terminal app (Terminal.app or iTerm) to the Accessibility list.');
      console.error('Then run: ghosttype enroll');
      process.exit(1);
    }
    throw err;
  }

  const allEvents = [];
  const featureWindows = [];
  let downCount = 0;
  let lastWindowAt = 0;
  let currentPromptIdx = 0;

  capture.on('key', (event) => {
    allEvents.push(event);
    if (event.type === 'down') {
      downCount++;

      // Extract features from sliding windows
      if (downCount >= WINDOW_SIZE && downCount - lastWindowAt >= STRIDE) {
        lastWindowAt = downCount;
        const downs = allEvents.filter(e => e.type === 'down');
        const recentDowns = downs.slice(-WINDOW_SIZE);
        const windowStart = recentDowns[0].ts;
        const windowEnd = recentDowns[recentDowns.length - 1].ts + 500;
        const windowEvents = allEvents.filter(e => e.ts >= windowStart && e.ts <= windowEnd);
        const features = extractFeatures(windowEvents);
        featureWindows.push(features);
      }
    }
  });

  // Interactive prompts
  process.stdout.write(`\x1b[36mPhase 1: Free typing\x1b[0m\n`);
  process.stdout.write(`${PROMPTS[0]}\n\n`);
  process.stdout.write(`\x1b[2mPress Enter when done with each section. Progress: 0/${MIN_WINDOWS} windows\x1b[0m\n\n`);

  // Use readline for prompts
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin, output: process.stdout });

  const askNext = () => new Promise((resolve) => {
    rl.question('', () => resolve());
  });

  // Free typing phase
  await askNext();

  // Guided phrases
  for (let i = 1; i < PROMPTS.length && featureWindows.length < MIN_WINDOWS * 2; i++) {
    currentPromptIdx = i;
    const progress = featureWindows.length;
    const needed = MIN_WINDOWS;

    if (progress >= needed) {
      console.log(`\n\x1b[32m✓ Got enough data (${progress} windows). A few more for accuracy...\x1b[0m\n`);
    }

    if (i === 8) {
      process.stdout.write(`\n\x1b[36mPhase 2: Code-like typing\x1b[0m\n`);
    } else if (i === 1) {
      process.stdout.write(`\n\x1b[36mPhase 2: Guided phrases\x1b[0m\n`);
    }

    process.stdout.write(`\n\x1b[2m[${progress}/${needed} windows]\x1b[0m Type this:\n`);
    process.stdout.write(`\x1b[1;33m${PROMPTS[i]}\x1b[0m\n\n`);
    await askNext();
  }

  rl.close();
  capture.stop();

  console.log(`\n\x1b[2mCollected ${featureWindows.length} feature windows from ${downCount} keystrokes.\x1b[0m`);

  if (featureWindows.length < 5) {
    console.error('\x1b[31mNot enough typing data. Please try again and type more.\x1b[0m');
    process.exit(1);
  }

  // Save features and train
  console.log('\x1b[36mTraining your biometric model...\x1b[0m');
  const featuresPath = join(CONFIG_DIR, 'enrollment_features.json');
  writeFileSync(featuresPath, JSON.stringify(featureWindows));

  try {
    const result = await train(featuresPath);
    console.log(`\n\x1b[1;32m👻 Enrollment complete!\x1b[0m`);
    console.log(`\x1b[2mModel format: ${result.format} | Samples: ${result.samples} | Features: ${result.features}\x1b[0m`);
    console.log(`\nRun \x1b[1mghosttype watch\x1b[0m to start monitoring.\n`);
  } catch (err) {
    console.error(`\x1b[31mTraining failed: ${err.message}\x1b[0m`);
    process.exit(1);
  }
}
