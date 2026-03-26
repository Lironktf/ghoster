# 👻 ghosttype

**Your terminal knows when it's not you typing.**

ghosttype uses your typing rhythm as a biometric fingerprint. It learns how you type — not *what* you type — and locks your terminal when someone else sits down at your keyboard.

## How it works

1. **Enroll** (~2 min): Type naturally. ghosttype learns your unique rhythm — dwell times, flight times, n-graph patterns, typing speed.
2. **Watch**: ghosttype monitors keystrokes in the background. A one-class SVM scores each window of 20 keystrokes.
3. **Detect**: When confidence drops below threshold for 3 consecutive windows, the terminal locks with a message:

```
👻 I know you're not lironkatsif.
Terminal locked. Owner must authenticate to continue.
```

## Privacy

ghosttype **never records what you type**. It only captures timing metadata — when keys are pressed and released, not which keys. Key identities are hashed internally.

## Quick Start

```bash
# Clone and setup
git clone https://github.com/YOUR_USERNAME/ghosttype.git
cd ghosttype
./setup.sh

# Enroll your typing pattern
node src/cli/index.js enroll

# Start watching
node src/cli/index.js watch

# In another terminal, see live confidence
node src/cli/index.js status --follow
```

## Requirements

- macOS (uses CGEventTap for keyboard capture)
- Node.js 18+
- Python 3.8+ with scikit-learn, numpy
- Accessibility permission (System Settings > Privacy > Accessibility)

## Commands

| Command | Description |
|---------|-------------|
| `ghosttype enroll` | Train on your typing pattern (~2 min) |
| `ghosttype enroll --force` | Re-enroll (overwrite existing profile) |
| `ghosttype watch` | Monitor keystrokes, lock on intruder |
| `ghosttype status` | Show current confidence score |
| `ghosttype status --follow` | Live confidence display |
| `ghosttype config` | Show current settings |
| `ghosttype config sensitivity <low\|medium\|high>` | Adjust detection sensitivity |
| `ghosttype config webhook <url>` | Set Slack/Discord webhook for alerts |

## How the ML Works

- **Features** (25-dimensional vector per window):
  - Dwell time stats (mean, std, min, max, median)
  - Flight time stats
  - Digraph timing stats
  - Trigraph timing stats
  - Error rate (backspace frequency)
  - Typing speed (keys/sec)
  - Keystroke counts

- **Model**: One-class SVM (RBF kernel) trained only on your data. No "intruder" examples needed — it's anomaly detection.
- **Inference**: Sliding window of 20 keystrokes, stride of 5. New prediction every ~5 keystrokes.
- **Lockout trigger**: 3 consecutive windows below confidence threshold (~30 keystrokes).

## License

MIT
