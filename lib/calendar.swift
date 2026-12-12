// Writes the next 48 hours of Calendar events that have a place to the file named in argv[1].
import EventKit
import Foundation

let out = URL(fileURLWithPath: CommandLine.arguments[1])
func finish(_ body: [String: Any]) -> Never {
    try! JSONSerialization.data(withJSONObject: body).write(to: out, options: .atomic)
    exit(0)
}

let store = EKEventStore()
let done = DispatchSemaphore(value: 0)
var allowed = false
store.requestFullAccessToEvents { ok, _ in allowed = ok; done.signal() }
if done.wait(timeout: .now() + 60) == .timedOut || !allowed { finish(["ok": false]) }

let now = Date()
let window = store.predicateForEvents(withStart: now.addingTimeInterval(-6 * 3600), end: now.addingTimeInterval(48 * 3600), calendars: nil)
let iso = ISO8601DateFormatter()
let events = store.events(matching: window)
    .filter { !$0.isAllDay && $0.endDate > now && !($0.location ?? "").isEmpty }
    .sorted { $0.startDate < $1.startDate }
    .prefix(12)
    .map { ["title": $0.title ?? "Busy", "location": $0.location!, "start": iso.string(from: $0.startDate), "end": iso.string(from: $0.endDate)] }
finish(["ok": true, "events": Array(events)])
