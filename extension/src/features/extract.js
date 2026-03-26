// Feature extraction for keystroke dynamics — browser-compatible, no dependencies.

const GhostFeatures = (() => {

  function stats(arr) {
    if (arr.length === 0) return { mean: 0, std: 0, min: 0, max: 0, median: 0 };
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const variance = arr.reduce((sum, v) => sum + (v - mean) ** 2, 0) / arr.length;
    const std = Math.sqrt(variance);
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return { mean, std, min: sorted[0], max: sorted[sorted.length - 1], median };
  }

  function extractFeatures(events) {
    // Dwell times (key-down to key-up for same key)
    const pending = new Map();
    const dwells = [];
    const flights = [];
    let lastUp = null;

    for (const e of events) {
      if (e.type === 'down') {
        pending.set(e.code, e.ts);
        if (lastUp !== null) {
          flights.push(e.ts - lastUp);
          lastUp = null;
        }
      } else if (e.type === 'up') {
        if (pending.has(e.code)) {
          dwells.push(e.ts - pending.get(e.code));
          pending.delete(e.code);
        }
        lastUp = e.ts;
      }
    }

    // Digraph times (down-to-down)
    const downs = events.filter(e => e.type === 'down');
    const digraphs = [];
    for (let i = 1; i < downs.length; i++) {
      digraphs.push(downs[i].ts - downs[i - 1].ts);
    }

    // Trigraph times (down[i] to down[i+2])
    const trigraphs = [];
    for (let i = 2; i < downs.length; i++) {
      trigraphs.push(downs[i].ts - downs[i - 2].ts);
    }

    // Error rate (Backspace frequency)
    const backspaces = downs.filter(e => e.code === 'Backspace').length;
    const errorRate = downs.length > 0 ? backspaces / downs.length : 0;

    // Typing speed (keys/sec)
    let speed = 0;
    if (downs.length >= 2) {
      const duration = (downs[downs.length - 1].ts - downs[0].ts) / 1000;
      if (duration > 0) speed = downs.length / duration;
    }

    const ds = stats(dwells);
    const fs = stats(flights);
    const dgs = stats(digraphs);
    const tgs = stats(trigraphs);

    return [
      ds.mean, ds.std, ds.min, ds.max, ds.median,
      fs.mean, fs.std, fs.min, fs.max, fs.median,
      dgs.mean, dgs.std, dgs.min, dgs.max, dgs.median,
      tgs.mean, tgs.std, tgs.min, tgs.max, tgs.median,
      errorRate, speed,
    ];
  }

  return { extractFeatures, stats };
})();

if (typeof module !== 'undefined') module.exports = GhostFeatures;
