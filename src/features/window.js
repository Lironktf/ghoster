import { extractFeatures } from './index.js';

const WINDOW_SIZE = 20;  // key-down events per window
const STRIDE = 5;        // new inference every N key-downs

export class SlidingWindow {
  #events = [];
  #downCount = 0;
  #lastInferenceAt = 0;
  #onFeatures = null;

  constructor(onFeatures) {
    this.#onFeatures = onFeatures;
  }

  push(event) {
    this.#events.push(event);

    if (event.type === 'down') {
      this.#downCount++;
    }

    // Trim old events to keep memory bounded (keep 2x window worth of events)
    if (this.#events.length > WINDOW_SIZE * 4) {
      this.#events = this.#events.slice(-WINDOW_SIZE * 3);
    }

    // Check if we should run inference
    if (this.#downCount >= WINDOW_SIZE &&
        this.#downCount - this.#lastInferenceAt >= STRIDE) {
      this.#lastInferenceAt = this.#downCount;
      this.#runInference();
    }
  }

  #runInference() {
    // Get the last WINDOW_SIZE key-down events and all related events
    const downs = this.#events.filter(e => e.type === 'down');
    const recentDowns = downs.slice(-WINDOW_SIZE);
    if (recentDowns.length < WINDOW_SIZE) return;

    const windowStart = recentDowns[0].ts;
    const windowEnd = recentDowns[recentDowns.length - 1].ts + 500; // include key-ups

    // Get all events in this time range
    const windowEvents = this.#events.filter(
      e => e.ts >= windowStart && e.ts <= windowEnd
    );

    const features = extractFeatures(windowEvents);
    this.#onFeatures(features, this.#downCount);
  }

  get keyCount() {
    return this.#downCount;
  }

  reset() {
    this.#events = [];
    this.#downCount = 0;
    this.#lastInferenceAt = 0;
  }
}
