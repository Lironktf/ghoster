#!/usr/bin/env python3
"""Train a one-class SVM on keystroke feature vectors and export to ONNX."""

import json
import sys
import os
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
import pickle

def main():
    if len(sys.argv) < 2:
        print("Usage: train.py <features.json> [output_dir]", file=sys.stderr)
        sys.exit(1)

    features_path = sys.argv[1]
    output_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser("~/.ghosttype")

    os.makedirs(output_dir, exist_ok=True)

    with open(features_path) as f:
        data = json.load(f)

    if len(data) < 5:
        print(f"ERROR: Need at least 5 feature windows, got {len(data)}", file=sys.stderr)
        sys.exit(1)

    X = np.array(data, dtype=np.float64)

    # Standardize features
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    # Train Isolation Forest
    # contamination=0.01 means we expect at most 1% of training data to be anomalous.
    # Isolation Forest works much better than One-Class SVM on high-dimensional data
    # with small sample sizes — it doesn't suffer from the curse of dimensionality.
    # n_estimators=200 gives a stable, smooth boundary.
    model = IsolationForest(
        n_estimators=200,
        contamination=0.01,
        random_state=42,
    )
    model.fit(X_scaled)

    # Validate: check what fraction of training data is classified as owner
    train_preds = model.predict(X_scaled)
    owner_rate = (train_preds == 1).sum() / len(train_preds)
    print(f"Training self-accuracy: {owner_rate*100:.0f}% ({(train_preds==1).sum()}/{len(train_preds)} windows classified as owner)", file=sys.stderr)
    if owner_rate < 0.9:
        print(f"WARNING: Model only recognizes {owner_rate*100:.0f}% of your own typing. Consider re-enrolling with more data.", file=sys.stderr)

    # Save calibration data (score distribution on training data)
    train_scores = model.decision_function(X_scaled)
    calibration = {
        'mean': float(train_scores.mean()),
        'std': float(train_scores.std()),
        'min': float(train_scores.min()),
        'max': float(train_scores.max()),
    }
    cal_path = os.path.join(output_dir, "calibration.pkl")
    with open(cal_path, 'wb') as f:
        pickle.dump(calibration, f)

    # Save scaler and model as pickle (for ONNX export we need skl2onnx)
    scaler_path = os.path.join(output_dir, "scaler.pkl")
    model_path = os.path.join(output_dir, "model.pkl")

    with open(scaler_path, 'wb') as f:
        pickle.dump(scaler, f)
    with open(model_path, 'wb') as f:
        pickle.dump(model, f)

    # Try ONNX export
    try:
        from skl2onnx import convert_sklearn
        from skl2onnx.common.data_types import FloatTensorType

        initial_type = [('float_input', FloatTensorType([None, X.shape[1]]))]

        # Export scaler
        scaler_onnx = convert_sklearn(scaler, initial_types=initial_type)
        scaler_onnx_path = os.path.join(output_dir, "scaler.onnx")
        with open(scaler_onnx_path, 'wb') as f:
            f.write(scaler_onnx.SerializeToString())

        # Export SVM
        svm_onnx = convert_sklearn(svm, initial_types=initial_type)
        svm_onnx_path = os.path.join(output_dir, "model.onnx")
        with open(svm_onnx_path, 'wb') as f:
            f.write(svm_onnx.SerializeToString())

        print(json.dumps({
            "status": "ok",
            "format": "onnx",
            "samples": len(data),
            "features": X.shape[1],
            "model_path": svm_onnx_path,
            "scaler_path": scaler_onnx_path,
        }))
    except ImportError:
        # Fall back to pickle-based inference
        print(json.dumps({
            "status": "ok",
            "format": "pickle",
            "samples": len(data),
            "features": X.shape[1],
            "model_path": model_path,
            "scaler_path": scaler_path,
        }))

if __name__ == '__main__':
    main()
