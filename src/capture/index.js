import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BINARY_PATH = join(__dirname, 'keycapture');

export class KeyCapture extends EventEmitter {
  #proc = null;
  #buffer = '';
  #stopped = false;

  start() {
    this.#stopped = false;
    return new Promise((resolve, reject) => {
      this.#proc = spawn(BINARY_PATH, [], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      this.#proc.stderr.on('data', (chunk) => {
        const msg = chunk.toString().trim();
        if (msg === 'READY') {
          resolve();
        } else if (msg.startsWith('ERROR:')) {
          reject(new Error(msg));
        }
      });

      this.#proc.stdout.on('data', (chunk) => {
        this.#buffer += chunk.toString();
        const lines = this.#buffer.split('\n');
        this.#buffer = lines.pop(); // keep incomplete line in buffer

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line);
            this.emit('key', event);
          } catch {
            // skip malformed lines
          }
        }
      });

      this.#proc.on('error', (err) => reject(err));
      this.#proc.on('exit', (code) => {
        // Don't emit error if we intentionally stopped
        if (code !== 0 && !this.#stopped) {
          this.emit('error', new Error(`keycapture exited with code ${code}`));
        }
        this.emit('close');
      });
    });
  }

  stop() {
    if (this.#proc) {
      this.#stopped = true;
      this.#proc.kill('SIGTERM');
      this.#proc = null;
    }
  }
}
