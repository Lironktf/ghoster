#!/bin/bash
set -e

echo "👻 ghosttype setup"
echo ""

# Check Swift
if ! command -v swiftc &>/dev/null; then
    echo "Error: Swift compiler not found. Install Xcode Command Line Tools:"
    echo "  xcode-select --install"
    exit 1
fi

# Check Python
if ! command -v python3 &>/dev/null; then
    echo "Error: Python 3 not found. Install: https://python.org/downloads/"
    exit 1
fi

# Check Python deps
if ! python3 -c "import sklearn, numpy" 2>/dev/null; then
    echo "Installing Python dependencies..."
    pip3 install scikit-learn numpy
fi

# Compile Swift key capture binary
echo "Compiling key capture binary..."
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
swiftc -O -o "$SCRIPT_DIR/src/capture/keycapture" "$SCRIPT_DIR/src/capture/KeyCapture.swift"

echo ""
echo "✓ Setup complete!"
echo ""
echo "Usage:"
echo "  node src/cli/index.js enroll    # Train on your typing (~2 min)"
echo "  node src/cli/index.js watch     # Start monitoring"
echo "  node src/cli/index.js status    # Check current status"
