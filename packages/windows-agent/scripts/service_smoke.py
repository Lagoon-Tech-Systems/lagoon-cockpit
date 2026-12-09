"""Call a running agent the way the app does, and check each answer.

It only reads: no service is started, stopped or restarted, and no process is
killed. It is run in CI against the agent installed as a Windows service.

Usage:
    python scripts/service_smoke.py <base-url> [--service NAME] [--tries N]

The API key is read from the environment variable AGENT_API_KEY.

With --service, the agent must list that service as running, and its
Application event log must hold real entries: proof that pywin32 works on the
host, since without it the agent answers with a placeholder entry.
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request


def fail(message):
    print(f"service-smoke: {message}", file=sys.stderr)
    sys.exit(1)


def call(base, path, token=None, body=None):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(base + path, data=data, method="GET" if body is None else "POST")
    request.add_header("Content-Type", "application/json")
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return response.status, json.loads(response.read().decode())
    except urllib.error.HTTPError as error:
        return error.code, {}


def expect_ok(base, path, token=None, body=None):
    status, answer = call(base, path, token, body)
    if status != 200:
        fail(f"{path} answered {status}, expected 200")
    return answer


def wait_for_health(base, tries):
    for attempt in range(1, tries + 1):
        try:
            status, answer = call(base, "/health")
            if status == 200 and answer.get("status") == "ok":
                return attempt
        except OSError:
            # The agent is not listening yet: try again after the pause.
            pass
        time.sleep(2)
    fail(f"/health did not answer ok after {tries} tries")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("base")
    parser.add_argument("--service")
    parser.add_argument("--tries", type=int, default=30)
    args = parser.parse_args()
    base = args.base.rstrip("/")
    key = os.environ.get("AGENT_API_KEY") or fail("AGENT_API_KEY is not set")

    attempt = wait_for_health(base, args.tries)
    print(f"service-smoke: /health ok (try {attempt})", flush=True)

    status, _ = call(base, "/api/overview")
    if status != 401:
        fail(f"/api/overview without a token answered {status}, expected 401")
    status, _ = call(base, "/auth/token", body={"apiKey": key + "-wrong"})
    if status != 401:
        fail(f"/auth/token with a wrong key answered {status}, expected 401")
    print("service-smoke: no token and a wrong key are refused", flush=True)

    token = expect_ok(base, "/auth/token", body={"apiKey": key}).get("accessToken")
    if not token:
        fail("/auth/token gave no accessToken")

    overview = expect_ok(base, "/api/overview", token)
    if overview.get("platform") != "windows" or "error" in overview.get("system", {}):
        fail(f"/api/overview: unexpected answer {overview}")

    metrics = expect_ok(base, "/api/system/metrics", token)
    if not metrics.get("cpuCount") or not metrics.get("memory", {}).get("total"):
        fail(f"/api/system/metrics: unexpected answer {metrics}")

    services = expect_ok(base, "/api/services", token).get("services")
    if not isinstance(services, list):
        fail("/api/services gave no list")

    entries = expect_ok(base, "/api/eventlog?source=Application&limit=20", token).get("entries")
    if not isinstance(entries, list):
        fail("/api/eventlog gave no list")

    if args.service:
        found = [s for s in services if s.get("name") == args.service]
        if not found or found[0].get("status") != "running":
            fail(f"/api/services does not list {args.service} as running")
        if not entries or any(e.get("source") == "mock" for e in entries):
            fail("/api/eventlog gave no real Application entries")

    print(
        f"service-smoke: overview, metrics, {len(services)} services "
        f"and {len(entries)} event log entries answered"
    )


if __name__ == "__main__":
    main()
