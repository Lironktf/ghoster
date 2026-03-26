import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PREDICT_SCRIPT = join(__dirname, '..', '..', 'python', 'predict.py');
const TRAIN_SCRIPT = join(__dirname, '..', '..', 'python', 'train.py');
const MODEL_DIR = join(homedir(), '.ghosttype');

export function modelExists() {
  return existsSync(join(MODEL_DIR, 'model.pkl'));
}

/**
 * Score a feature vector against the trained model.
 * @param {number[]} features - 25-element feature vector
 * @returns {Promise<{confidence: number, raw_score: number, is_owner: boolean}>}
 */
export function predict(features) {
  return new Promise((resolve, reject) => {
    const proc = execFile('python3', [PREDICT_SCRIPT], {
      timeout: 5000,
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`Prediction failed: ${stderr || error.message}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch {
        reject(new Error(`Invalid prediction output: ${stdout}`));
      }
    });

    proc.stdin.write(JSON.stringify(features));
    proc.stdin.end();
  });
}

/**
 * Train the model on collected feature vectors.
 * @param {string} featuresPath - Path to JSON file with feature arrays
 * @param {string} [outputDir] - Where to save the model
 * @returns {Promise<{status: string, format: string, samples: number}>}
 */
export function train(featuresPath, outputDir) {
  const args = [TRAIN_SCRIPT, featuresPath];
  if (outputDir) args.push(outputDir);

  return new Promise((resolve, reject) => {
    execFile('python3', args, {
      timeout: 30000,
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`Training failed: ${stderr || error.message}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch {
        reject(new Error(`Invalid training output: ${stdout}\n${stderr}`));
      }
    });
  });
}
