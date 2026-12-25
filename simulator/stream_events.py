import argparse
import random
import time
import urllib.request
import json

SAMPLE_EVENTS = [
    {
        "camera_id": "cam_gate_01",
        "zone": "north_perimeter",
        "severity": "high",
        "event_type": "unauthorized_entry",
        "confidence": 0.94,
        "details": "Person crossed restricted perimeter fence near gate 1 after hours.",
    },
    {
        "camera_id": "cam_dock_02",
        "zone": "loading_dock",
        "severity": "high",
        "event_type": "unauthorized_vehicle",
        "confidence": 0.91,
        "details": "Unregistered white delivery van parked in bay 2.",
    },
    {
        "camera_id": "cam_lobby_01",
        "zone": "main_lobby",
        "severity": "low",
        "event_type": "door_held_open",
        "confidence": 0.86,
        "details": "Main entrance glass door propped open for 180 seconds.",
    },
    {
        "camera_id": "cam_server_01",
        "zone": "server_room",
        "severity": "critical",
        "event_type": "tailgating_detected",
        "confidence": 0.97,
        "details": "Two individuals entered server corridor on a single badge swipe.",
    },
    {
        "camera_id": "cam_park_03",
        "zone": "west_parking",
        "severity": "medium",
        "event_type": "loitering",
        "confidence": 0.82,
        "details": "Individual stationary near EV chargers for over 12 minutes.",
    },
    {
        "camera_id": "cam_dock_01",
        "zone": "loading_dock",
        "severity": "medium",
        "event_type": "object_left_behind",
        "confidence": 0.88,
        "details": "Unattended crate detected beside roll-up door.",
    },
]


def send_event(base_url: str, api_key: str, event: dict) -> dict:
    url = f"{base_url.rstrip('/')}/api/v1/ingest/event"
    data = json.dumps(event).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "X-API-Key": api_key,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    parser = argparse.ArgumentParser(description="ArgusFlow lightweight event simulator")
    parser.add_argument("--url", default="http://localhost:8000", help="Backend base URL")
    parser.add_argument("--api-key", default="argus-dev-key-change-me", help="X-API-Key value")
    parser.add_argument("--count", type=int, default=6, help="Number of events to send")
    parser.add_argument("--delay", type=float, default=0.8, help="Delay between events in seconds")
    args = parser.parse_args()

    print(f"Streaming {args.count} events to {args.url} ...")
    for i in range(args.count):
        event = dict(random.choice(SAMPLE_EVENTS))
        # Slight jitter on confidence so repeated events look natural
        event["confidence"] = round(min(0.99, max(0.70, event["confidence"] + random.uniform(-0.04, 0.04))), 2)
        result = send_event(args.url, args.api_key, event)
        print(f"[{i+1}/{args.count}] {event['severity'].upper():8s} | {event['camera_id']:13s} -> {result['job_id']} ({result['status']})")
        if i < args.count - 1:
            time.sleep(args.delay)

    print("Done.")


if __name__ == "__main__":
    main()