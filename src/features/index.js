// Feature extraction for keystroke dynamics.
// Takes a window of key events and produces a feature vector.

/**
 * Compute dwell times (key-down to key-up for the same key).
 * @param {Array} events - Array of {type, keyCode, ts} events
 * @returns {number[]} - Array of dwell times in ms
 */
export function computeDwellTimes(events) {
  const pending = new Map(); // keyCode -> down timestamp
  const dwells = [];

  for (const e of events) {
    if (e.type === 'down') {
      pending.set(e.keyCode, e.ts);
    } else if (e.type === 'up' && pending.has(e.keyCode)) {
      dwells.push(e.ts - pending.get(e.keyCode));
      pending.delete(e.keyCode);
    }
  }
  return dwells;
}

/**
 * Compute flight times (key-up to next key-down).
 * @param {Array} events - sorted by timestamp
 * @returns {number[]} - Array of flight times in ms
 */
export function computeFlightTimes(events) {
  const flights = [];
  let lastUp = null;

  for (const e of events) {
    if (e.type === 'up') {
      lastUp = e.ts;
    } else if (e.type === 'down' && lastUp !== null) {
      flights.push(e.ts - lastUp);
      lastUp = null;
    }
  }
  return flights;
}

/**
 * Compute digraph timings (time from one key-down to next key-down).
 * @param {Array} events
 * @returns {number[]}
 */
export function computeDigraphTimes(events) {
  const downs = events.filter(e => e.type === 'down');
  const digraphs = [];
  for (let i = 1; i < downs.length; i++) {
    digraphs.push(downs[i].ts - downs[i - 1].ts);
  }
  return digraphs;
}

/**
 * Compute trigraph timings (time from key-down[i] to key-down[i+2]).
 * @param {Array} events
 * @returns {number[]}
 */
export function computeTrigraphTimes(events) {
  const downs = events.filter(e => e.type === 'down');
  const trigraphs = [];
  for (let i = 2; i < downs.length; i++) {
    trigraphs.push(downs[i].ts - downs[i - 2].ts);
  }
  return trigraphs;
}

/**
 * Count backspace events as a ratio of total keystrokes.
 * macOS keyCode 51 = backspace/delete
 * @param {Array} events
 * @returns {number} - error rate 0-1
 */
export function computeErrorRate(events) {
  const downs = events.filter(e => e.type === 'down');
  if (downs.length === 0) return 0;
  const backspaces = downs.filter(e => e.keyCode === 51).length;
  return backspaces / downs.length;
}

/**
 * Compute typing speed in keys per second over the window.
 * @param {Array} events
 * @returns {number}
 */
export function computeTypingSpeed(events) {
  const downs = events.filter(e => e.type === 'down');
  if (downs.length < 2) return 0;
  const duration = (downs[downs.length - 1].ts - downs[0].ts) / 1000; // seconds
  if (duration <= 0) return 0;
  return downs.length / duration;
}

function stats(arr) {
  if (arr.length === 0) return { mean: 0, std: 0, min: 0, max: 0, median: 0 };
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance = arr.reduce((sum, v) => sum + (v - mean) ** 2, 0) / arr.length;
  const std = Math.sqrt(variance);
  const sorted = [...arr].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { mean, std, min, max, median };
}

/**
 * Extract a full feature vector from a window of key events.
 * Returns a flat array of numbers suitable for ML input.
 * @param {Array} events - Array of {type, keyCode, ts} events in a window
 * @returns {number[]} - Feature vector (25 features)
 */
export function extractFeatures(events) {
  const dwells = computeDwellTimes(events);
  const flights = computeFlightTimes(events);
  const digraphs = computeDigraphTimes(events);
  const trigraphs = computeTrigraphTimes(events);
  const errorRate = computeErrorRate(events);
  const speed = computeTypingSpeed(events);

  const ds = stats(dwells);
  const fs = stats(flights);
  const dgs = stats(digraphs);
  const tgs = stats(trigraphs);

  // 25-feature vector
  return [
    ds.mean, ds.std, ds.min, ds.max, ds.median,     // 5: dwell stats
    fs.mean, fs.std, fs.min, fs.max, fs.median,     // 5: flight stats
    dgs.mean, dgs.std, dgs.min, dgs.max, dgs.median, // 5: digraph stats
    tgs.mean, tgs.std, tgs.min, tgs.max, tgs.median, // 5: trigraph stats
    errorRate,                                        // 1: error rate
    speed,                                            // 1: typing speed (keys/sec)
    dwells.length,                                    // 1: number of complete keystrokes
    flights.length,                                   // 1: number of transitions
    digraphs.length,                                  // 1: number of digraphs
  ];
}

export const FEATURE_NAMES = [
  'dwell_mean', 'dwell_std', 'dwell_min', 'dwell_max', 'dwell_median',
  'flight_mean', 'flight_std', 'flight_min', 'flight_max', 'flight_median',
  'digraph_mean', 'digraph_std', 'digraph_min', 'digraph_max', 'digraph_median',
  'trigraph_mean', 'trigraph_std', 'trigraph_min', 'trigraph_max', 'trigraph_median',
  'error_rate', 'typing_speed', 'num_dwells', 'num_flights', 'num_digraphs',
];
