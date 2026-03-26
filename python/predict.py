#!/usr/bin/env python3
"""Score a feature vector against the trained model. Returns confidence 0-100."""

import json
import sys
import os
import numpy as np
import pickle

def main():
    model_dir = os.path.expanduser("~/.ghosttype")
    scaler_path = os.path.join(model_dir, "scaler.pkl")
    model_path = os.path.join(model_dir, "model.pkl")

    if not os.path.exists(model_path):
        print(json.dumps({"error": "No model found. Run ghosttype enroll first."}))
        sys.exit(1)

    # Read feature vector from stdin (JSON array)
    features = json.loads(sys.stdin.read())
    X = np.array([features], dtype=np.float64)

    with open(scaler_path, 'rb') as f:
        scaler = pickle.load(f)
    with open(model_path, 'rb') as f:
        model = pickle.load(f)

    X_scaled = scaler.transform(X)

    # Isolation Forest decision_function:
    #   Higher score = more normal (owner). Lower/negative = more anomalous (intruder).
    #   The threshold is at 0 by default.
    score = float(model.decision_function(X_scaled)[0])
    prediction = int(model.predict(X_scaled)[0])  # 1 = owner, -1 = outlier

    # Convert to 0-100 confidence using calibration
    cal_path = os.path.join(model_dir, "calibration.pkl")
    if os.path.exists(cal_path):
        with open(cal_path, 'rb') as f:
            cal = pickle.load(f)

        # Isolation Forest scores for owner data typically range from cal['min'] to cal['max']
        # with mean around cal['mean']. Map this to a 0-100 confidence scale.
        # Score at cal['mean'] → ~90% (typical owner typing)
        # Score at 0 (boundary) → 50%
        # Score well below 0 → near 0%
        score_range = cal['mean'] - cal['min']  # how much owner scores vary
        if score_range < 0.001:
            score_range = max(cal['std'], 0.01)

        if score >= cal['mean']:
            # Above average owner score → 90-99%
            confidence = 90 + 9 * min((score - cal['mean']) / max(cal['max'] - cal['mean'], 0.01), 1.0)
        elif score >= 0:
            # Between boundary and mean → 50-90%
            t = score / max(cal['mean'], 0.01)
            confidence = 50 + 40 * t
        else:
            # Below boundary (outlier) → 0-50%
            # Exponential decay: further below → lower confidence
            confidence = 50 * np.exp(score / max(score_range, 0.01))
    else:
        confidence = 85.0 if prediction == 1 else 15.0

    confidence = max(0.0, min(99.0, float(confidence)))

    print(json.dumps({
        "confidence": round(confidence, 1),
        "raw_score": round(score, 4),
        "is_owner": prediction == 1,
    }))

if __name__ == '__main__':
    main()
