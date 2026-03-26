// Lightweight Isolation Forest — pure JS, no dependencies.
// Runs entirely in the browser for training and inference.

const GhostForest = (() => {

  // Average path length for unsuccessful search in a BST
  function avgPathLength(n) {
    if (n <= 1) return 0;
    if (n === 2) return 1;
    const H = Math.log(n - 1) + 0.5772156649; // Euler-Mascheroni constant
    return 2 * H - (2 * (n - 1)) / n;
  }

  class IsolationTree {
    constructor(maxDepth) {
      this.maxDepth = maxDepth;
      this.root = null;
    }

    fit(data, depth = 0) {
      if (data.length <= 1 || depth >= this.maxDepth) {
        return { type: 'leaf', size: data.length };
      }

      const nFeatures = data[0].length;
      const featureIdx = Math.floor(Math.random() * nFeatures);

      // Get min/max of chosen feature
      let min = Infinity, max = -Infinity;
      for (const row of data) {
        if (row[featureIdx] < min) min = row[featureIdx];
        if (row[featureIdx] > max) max = row[featureIdx];
      }

      if (min === max) {
        return { type: 'leaf', size: data.length };
      }

      const splitValue = min + Math.random() * (max - min);
      const left = [];
      const right = [];

      for (const row of data) {
        if (row[featureIdx] < splitValue) {
          left.push(row);
        } else {
          right.push(row);
        }
      }

      return {
        type: 'node',
        featureIdx,
        splitValue,
        left: this.fit(left, depth + 1),
        right: this.fit(right, depth + 1),
      };
    }

    pathLength(point, node, depth = 0) {
      if (!node || node.type === 'leaf') {
        return depth + avgPathLength(node ? node.size : 1);
      }

      if (point[node.featureIdx] < node.splitValue) {
        return this.pathLength(point, node.left, depth + 1);
      } else {
        return this.pathLength(point, node.right, depth + 1);
      }
    }
  }

  class IsolationForest {
    constructor({ nEstimators = 200, maxSamples = 256, contamination = 0.01 } = {}) {
      this.nEstimators = nEstimators;
      this.maxSamples = maxSamples;
      this.contamination = contamination;
      this.trees = [];
      this.threshold = 0;
      this.scaler = null;
    }

    // Standardize features (z-score normalization)
    _fitScaler(data) {
      const nFeatures = data[0].length;
      const means = new Array(nFeatures).fill(0);
      const stds = new Array(nFeatures).fill(0);

      for (const row of data) {
        for (let i = 0; i < nFeatures; i++) {
          means[i] += row[i];
        }
      }
      for (let i = 0; i < nFeatures; i++) {
        means[i] /= data.length;
      }

      for (const row of data) {
        for (let i = 0; i < nFeatures; i++) {
          stds[i] += (row[i] - means[i]) ** 2;
        }
      }
      for (let i = 0; i < nFeatures; i++) {
        stds[i] = Math.sqrt(stds[i] / data.length) || 1; // avoid div by 0
      }

      this.scaler = { means, stds };
    }

    _scale(point) {
      return point.map((v, i) => (v - this.scaler.means[i]) / this.scaler.stds[i]);
    }

    _scaleData(data) {
      return data.map(row => this._scale(row));
    }

    fit(data) {
      this._fitScaler(data);
      const scaled = this._scaleData(data);

      const sampleSize = Math.min(this.maxSamples, scaled.length);
      const maxDepth = Math.ceil(Math.log2(sampleSize));

      this.trees = [];
      for (let i = 0; i < this.nEstimators; i++) {
        // Subsample
        const sample = [];
        for (let j = 0; j < sampleSize; j++) {
          sample.push(scaled[Math.floor(Math.random() * scaled.length)]);
        }

        const tree = new IsolationTree(maxDepth);
        tree.root = tree.fit(sample);
        this.trees.push(tree);
      }

      // Compute anomaly scores on training data and set threshold
      const scores = scaled.map(point => this.anomalyScore(point, true));
      scores.sort((a, b) => a - b);

      // Threshold: score at contamination percentile (from the top)
      const idx = Math.floor(scores.length * (1 - this.contamination));
      this.threshold = scores[Math.min(idx, scores.length - 1)];

      // Store calibration stats
      const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
      const std = Math.sqrt(scores.reduce((s, v) => s + (v - mean) ** 2, 0) / scores.length);
      this.calibration = {
        mean,
        std,
        min: scores[0],
        max: scores[scores.length - 1],
        threshold: this.threshold,
      };

      return this;
    }

    // Raw anomaly score (lower = more anomalous)
    anomalyScore(point, preScaled = false) {
      const scaled = preScaled ? point : this._scale(point);
      const sampleSize = Math.min(this.maxSamples, this.trees.length > 0 ? 256 : 1);
      const c = avgPathLength(sampleSize);

      let avgPath = 0;
      for (const tree of this.trees) {
        avgPath += tree.pathLength(scaled, tree.root);
      }
      avgPath /= this.trees.length;

      // Anomaly score: 2^(-avgPath/c). Higher = more anomalous.
      // We INVERT this so higher = more normal (matches our confidence mapping).
      // Return the negative of the standard anomaly score.
      return -(2 ** (-avgPath / c));
    }

    // Predict: 1 = owner (normal), -1 = intruder (anomaly)
    predict(point) {
      const score = this.anomalyScore(point);
      return score >= this.threshold ? 1 : -1;
    }

    // Confidence 0-100
    confidence(point) {
      const score = this.anomalyScore(point);
      const cal = this.calibration;

      if (score >= cal.mean) {
        // Above average → 90-99%
        const range = cal.max - cal.mean || 0.01;
        return 90 + 9 * Math.min((score - cal.mean) / range, 1.0);
      } else if (score >= cal.threshold) {
        // Between threshold and mean → 55-90%
        const range = cal.mean - cal.threshold || 0.01;
        return 55 + 35 * ((score - cal.threshold) / range);
      } else {
        // Below threshold (outlier) → 0-55%
        // Exponential decay
        const dist = cal.threshold - score;
        const ref = cal.std || 0.01;
        return 55 * Math.exp(-dist / ref);
      }
    }

    // Serialize to JSON for chrome.storage
    toJSON() {
      return {
        nEstimators: this.nEstimators,
        maxSamples: this.maxSamples,
        contamination: this.contamination,
        trees: this.trees.map(t => ({ root: t.root, maxDepth: t.maxDepth })),
        threshold: this.threshold,
        scaler: this.scaler,
        calibration: this.calibration,
      };
    }

    // Deserialize from JSON
    static fromJSON(json) {
      const forest = new IsolationForest({
        nEstimators: json.nEstimators,
        maxSamples: json.maxSamples,
        contamination: json.contamination,
      });
      forest.trees = json.trees.map(t => {
        const tree = new IsolationTree(t.maxDepth);
        tree.root = t.root;
        return tree;
      });
      forest.threshold = json.threshold;
      forest.scaler = json.scaler;
      forest.calibration = json.calibration;
      return forest;
    }
  }

  return { IsolationForest };
})();

if (typeof module !== 'undefined') module.exports = GhostForest;
