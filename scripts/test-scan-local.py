import json, sys, time, urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3210"


def scan(payload):
    req = urllib.request.Request(
        f"{BASE}/api/scan", data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}
    )
    r = urllib.request.urlopen(req, timeout=90)
    events = []
    buf = b""
    while True:
        chunk = r.read(1)
        if not chunk:
            break
        buf += chunk
        if buf.endswith(b"\n\n"):
            for line in buf.decode().split("\n"):
                if line.startswith("data: "):
                    events.append(json.loads(line[6:]))
            buf = b""
    return events


ids = sys.argv[2:] or [
    "nutribullet-600-900",
    "dewalt-dwa11080",
    "coleman-424-425",
    "kidsview-infant-bouncer",
    "halo-lipstick-power-bank",
    "huel-unflavored",
    "ford-f-150-2025",
    "clean-zojirushi",
]
summary_out = []
for sid in ids:
    t = time.time()
    evs = scan({"sampleId": sid})
    res = [e for e in evs if e["type"] == "result"]
    err = [e for e in evs if e["type"] == "error"]
    steps = [e for e in evs if e["type"] == "step" and e["status"] == "done"]
    if err:
        print(sid, "ERROR", err)
        continue
    r = res[0]["result"]
    v = r["verdict"]
    print("=" * 90)
    print(sid, "→", v["verdict"], v["recallId"], f"conf {v['confidence']}", f"{(time.time()-t):.1f}s")
    print("  summary:", v["summary"][:200])
    print("  rationale:", v["rationale"][:240])
    print("  matched:", v["matched_fields"], "| mismatched:", v["mismatched_fields"])
    print("  clarify:", v["clarifying_question"])
    print("  claims:", len(r["citations"]), "verified:", sum(1 for c in r["citations"] if c["verified"]))
    for c in r["citations"][:4]:
        print("    -", c["text"], "|", c["quote"][:100], "|", c["sourceUrl"][:90], "| verified", c["verified"])
    print("  candidates:", [(c["source"], c["id"], c["score"]) for c in r["candidates"][:6]])
    print("  steps:", [(s["step"], s["detail"][:80]) for s in steps])
    print("  tavily:", r["diagnostics"]["tavily"])
    print("  sources:", [(s["name"].split("·")[0].strip(), s["hits"], s["ok"], s.get("note", "")[:60]) for s in r["diagnostics"]["sourcesQueried"]])
    print("  kit:", r["claimKit"]["emailTo"], "|", r["claimKit"]["emailSubject"][:90], "| claimUrl:", r["claimKit"]["claimUrl"])
    summary_out.append((sid, v["verdict"], v["recallId"], v["confidence"], len([c for c in r["citations"] if c["verified"]])))

print("\nSUMMARY")
for s in summary_out:
    print(" ", s)
