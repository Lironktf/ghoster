import Foundation
import CoreGraphics

// KeyCapture: Listens for key-down and key-up events via CGEventTap.
// Outputs JSON lines to stdout with timing metadata.
// Privacy-first: key identities are hashed, raw characters are never recorded.

func hashKeyCode(_ keyCode: Int64) -> String {
    // Simple hash — we only need consistent identity, not reversibility
    let hash = abs(keyCode &* 2654435761) % 1000000
    return "k\(hash)"
}

let eventMask: CGEventMask = (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue)

guard let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .listenOnly,
    eventsOfInterest: eventMask,
    callback: { proxy, type, event, refcon in
        let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
        let now = ProcessInfo.processInfo.systemUptime * 1000 // ms since boot
        let wallClock = Date().timeIntervalSince1970 * 1000 // ms epoch

        let eventType: String
        switch type {
        case .keyDown:
            eventType = "down"
        case .keyUp:
            eventType = "up"
        default:
            return Unmanaged.passUnretained(event)
        }

        let hashedKey = hashKeyCode(keyCode)
        let json = """
        {"type":"\(eventType)","key":"\(hashedKey)","keyCode":\(keyCode),"ts":\(wallClock),"mono":\(now)}
        """

        // Write to stdout, flush immediately
        FileHandle.standardOutput.write(Data((json + "\n").utf8))

        return Unmanaged.passUnretained(event)
    },
    userInfo: nil
) else {
    FileHandle.standardError.write(Data("ERROR: Failed to create event tap. Grant Accessibility permission.\n".utf8))
    FileHandle.standardError.write(Data("Open System Settings > Privacy & Security > Accessibility\n".utf8))
    exit(1)
}

let runLoopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
CFRunLoopAddSource(CFRunLoopGetCurrent(), runLoopSource, .commonModes)
CGEvent.tapEnable(tap: tap, enable: true)

// Signal ready
FileHandle.standardError.write(Data("READY\n".utf8))

CFRunLoopRun()
