import datetime as dt, json, os, sys, time, types
from unittest.mock import MagicMock
os.environ["GITHUB_ANALYTICS_CACHE_TABLE"] = "x"
sys.modules["boto3"] = MagicMock()
sys.path.insert(0, "backend/functions")
import github_analytics as g
real = g.urllib.request.urlopen
def authed(request, **kw):
    if request.full_url.startswith(g.API_BASE):
        request.add_header("Authorization", "Bearer " + os.environ["GITHUB_TOKEN"])
    return real(request, **kw)
g.urllib.request.urlopen = authed
reports = {}
for attempt in range(6):
    for name in g.REPOSITORIES:
        if (reports.get(name) or {}).get("activity", {}).get("status") != "ready":
            try: reports[name] = g.build_report(reports.get(name), name)
            except Exception as e: print("FAILED", name, type(e).__name__, e)
    if all((reports.get(n) or {}).get("activity", {}).get("status") == "ready" for n in g.REPOSITORIES): break
    time.sleep(10)
now = dt.datetime.now(dt.timezone.utc)
base = g.refresh_slot(now)
def due(name):
    s = base + dt.timedelta(hours=1)
    while name not in g.repositories_for_refresh(s): s += dt.timedelta(hours=1)
    return s.isoformat()
listing = [{"name": n, "fullName": f"{g.OWNER}/{n}", "label": c["label"]} for n, c in g.REPOSITORIES.items()]
out = {n: {**r, "cacheStatus": "fresh", "repositories": listing, "nextRefreshAt": due(n)} for n, r in reports.items()}
out["all"] = {"reports": {n: {**r, "cacheStatus": "fresh"} for n, r in reports.items()}, "repositories": listing, "cacheStatus": "fresh", "nextRefreshAt": due(g.REPOSITORY)}
json.dump(out, open("reports.json", "w"))
summary = {n: {"commits": r["totalCommits"], "30d": r["commits30d"], "loc": r["loc"]["total"], "runs": r["workflow"], "weeks": len(r["activity"]["weeks"]), "activity": r["activity"]["status"], "bytes": len(json.dumps(r))} for n, r in reports.items()}
json.dump(summary, open("summary.json", "w"), indent=1); print(json.dumps(summary))
