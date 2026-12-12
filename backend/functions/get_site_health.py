"""Admin-only operational health for the Ian Truong Photography stack."""

from __future__ import annotations

import datetime as dt
import http.client
import logging
import os
import time
from urllib.parse import urlencode, urlsplit

import boto3

from audit_helpers import actor_context, emit_audit_event
from auth_helpers import require_admin
from front_door import verify_front_door_request
from response_helpers import json_response


logger = logging.getLogger("photography_api.site_health")
logger.setLevel(logging.INFO)
cloudformation = boto3.client("cloudformation")
cloudwatch = boto3.client("cloudwatch")
edge_cloudwatch = boto3.client("cloudwatch", region_name="us-east-1")

_HEALTHY_STACK_STATUSES = {"CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"}
# The ten alarms that email the owner, by Region, with the label the admin
# page shows. Most are named in plain English already; the two edge alarms
# keep their technical names because other stacks match on them.
_HOME_ALARMS = (
    "Website is down",
    "Website features failing",
    "Security alert",
    "Backups stopped",
    "New photos failed to process",
    "Album changes failed",
    "Album download failed",
)
_EDGE_ALARMS = {
    "ian-photography-frontend-5xx-{stage}": "Website pages failing",
    "ian-photography-frontend-traffic-{stage}": "Unusual website traffic",
    "TruongPaper photo feed is down": "TruongPaper photo feed is down",
}
# Failure queues that are shown here instead of emailing.
_BACKGROUND_QUEUES = (
    ("async", "ian-photography-async-failures-{stage}"),
    ("comparisons", "ian-photography-original-comparison-failures-{stage}"),
    ("alerts", "ian-photography-security-events-{stage}-dlq"),
)
_BACKGROUND_WINDOW = dt.timedelta(days=7)


def _now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _public_check(check_id, label, path, method="GET"):
    base = urlsplit(os.environ["FRONTEND_URL"])
    if base.scheme != "https" or not base.hostname or base.username or base.password or base.port not in {None, 443}:
        raise ValueError("Invalid configured frontend URL")
    target_path = f"{base.path.rstrip('/')}{path}" or "/"
    started = time.monotonic()
    connection = http.client.HTTPSConnection(base.hostname, 443, timeout=4)
    try:
        connection.request(method, target_path, headers={"User-Agent": "IanTruongPhotography-SiteHealth/1.0"})
        response = connection.getresponse()
        response.read(1024)
        latency_ms = round((time.monotonic() - started) * 1000)
        healthy = 200 <= response.status < 400
        return {
            "id": check_id,
            "label": label,
            "status": "healthy" if healthy else "incident",
            "detail": f"HTTP {response.status}",
            "latencyMs": latency_ms,
        }
    except Exception as error:
        logger.warning("site_health_check_failed check=%s error_type=%s", check_id, type(error).__name__)
        return {"id": check_id, "label": label, "status": "incident", "detail": "Unavailable", "latencyMs": None}
    finally:
        connection.close()


def _stack_check():
    try:
        stack = cloudformation.describe_stacks(StackName=os.environ["STACK_NAME"])["Stacks"][0]
        status = stack.get("StackStatus", "UNKNOWN")
        return {
            "id": "infrastructure",
            "label": "AWS infrastructure",
            "status": "healthy" if status in _HEALTHY_STACK_STATUSES else "incident",
            "detail": status.replace("_", " ").title(),
            "latencyMs": None,
        }
    except Exception as error:
        logger.warning("site_health_stack_failed error_type=%s", type(error).__name__)
        return {"id": "infrastructure", "label": "AWS infrastructure", "status": "unknown", "detail": "Status unavailable", "latencyMs": None}


def _iso(value):
    return value.isoformat().replace("+00:00", "Z") if value else None


def _alarms():
    stage = os.environ["APPLICATION_STAGE"]
    groups = (
        (cloudwatch, {name: name for name in _HOME_ALARMS}),
        (edge_cloudwatch, {name.format(stage=stage): label for name, label in _EDGE_ALARMS.items()}),
    )
    alarms = []
    unavailable = False
    for client, labels in groups:
        found = set()
        try:
            response = client.describe_alarms(AlarmNames=list(labels), MaxRecords=100)
            for alarm in response.get("MetricAlarms", []):
                name = alarm.get("AlarmName", "")
                if name not in labels:
                    continue
                found.add(name)
                alarms.append({
                    "name": labels[name],
                    "description": str(alarm.get("AlarmDescription") or "Website alarm"),
                    "state": str(alarm.get("StateValue") or "INSUFFICIENT_DATA"),
                    "updatedAt": _iso(alarm.get("StateUpdatedTimestamp")),
                })
        except Exception as error:
            logger.warning("site_health_alarms_failed error_type=%s", type(error).__name__)
        for name in labels.keys() - found:
            unavailable = True
            alarms.append({
                "name": labels[name],
                "description": "Expected website alarm is unavailable",
                "state": "INSUFFICIENT_DATA",
                "updatedAt": None,
            })
    alarms.append(_background_jobs())
    if alarms[-1]["state"] == "INSUFFICIENT_DATA":
        unavailable = True
    alarms.sort(key=lambda item: ({"ALARM": 0, "INSUFFICIENT_DATA": 1, "OK": 2}.get(item["state"], 1), item["name"]))
    return alarms, "Some alarm statuses are unavailable" if unavailable else None


def _background_jobs():
    """Failed jobs that do not email: new ones in the last week turn this red."""

    stage = os.environ["APPLICATION_STAGE"]
    row = {"name": "Background jobs", "state": "INSUFFICIENT_DATA", "updatedAt": None,
           "description": "Background job status is unavailable"}
    end = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0) + dt.timedelta(hours=1)
    queries = []
    for key, pattern in _BACKGROUND_QUEUES:
        queries.append({"Id": f"waiting_{key}", "ReturnData": True, "MetricStat": {
            "Metric": {"Namespace": "AWS/SQS", "MetricName": "ApproximateNumberOfMessagesVisible",
                       "Dimensions": [{"Name": "QueueName", "Value": pattern.format(stage=stage)}]},
            "Period": 3600, "Stat": "Maximum"}})
        queries.append({"Id": f"new_{key}", "ReturnData": True, "Expression": f"DIFF(FILL(waiting_{key}, 0))"})
    try:
        response = cloudwatch.get_metric_data(MetricDataQueries=queries, StartTime=end - _BACKGROUND_WINDOW,
                                              EndTime=end, ScanBy="TimestampDescending")
    except Exception as error:
        logger.warning("site_health_background_failed error_type=%s", type(error).__name__)
        return row
    results = {item.get("Id"): item for item in response.get("MetricDataResults", [])}
    waiting, failed, latest = 0, 0, None
    for key, _ in _BACKGROUND_QUEUES:
        values = results.get(f"waiting_{key}", {}).get("Values") or [0]
        waiting += max(int(values[0]), 0)
        series = results.get(f"new_{key}", {})
        for timestamp, value in zip(series.get("Timestamps", []), series.get("Values", [])):
            if value > 0:
                failed += int(value)
                latest = max(latest, timestamp) if latest else timestamp
    if failed:
        row["state"] = "ALARM"
        row["description"] = (f"{failed} background job{'s' if failed != 1 else ''} failed in the last 7 days. "
                              "These don't email you; most, like hover-preview rebuilds, fix themselves.")
    else:
        row["state"] = "OK"
        row["description"] = "No background jobs failed in the last 7 days."
        if waiting:
            row["description"] += f" {waiting} older failure{'s are' if waiting != 1 else ' is'} kept for review."
    row["updatedAt"] = _iso(latest)
    return row


def _overall(checks, alarms, alarm_error):
    if any(check["status"] == "incident" for check in checks) or any(alarm["state"] == "ALARM" for alarm in alarms):
        return "incident"
    if alarm_error or any(check["status"] == "unknown" for check in checks) or any(alarm["state"] == "INSUFFICIENT_DATA" for alarm in alarms):
        return "degraded"
    return "healthy"


def handler(event, context):
    front_door_denied = verify_front_door_request(event, context)
    if front_door_denied:
        return front_door_denied
    denied = require_admin(event)
    if denied:
        return denied

    query = urlencode({"type": "photo", "limit": 1})
    checks = [
        _public_check("website", "Public website", "/", method="HEAD"),
        _public_check("api", "Public album API", f"/api/public/albums?{query}"),
        _stack_check(),
    ]
    alarms, alarm_error = _alarms()
    overall = _overall(checks, alarms, alarm_error)
    actor_type, auth_method = actor_context(event)
    emit_audit_event(
        event_name="provider.site_health",
        outcome="success",
        action="provider.site_health.view",
        resource_type="provider",
        reason_code=f"{overall}_report",
        event=event,
        context=context,
        actor_type=actor_type,
        auth_method=auth_method,
        severity="warning" if overall != "healthy" else "info",
    )
    active = sum(alarm["state"] == "ALARM" for alarm in alarms)
    unknown = sum(alarm["state"] == "INSUFFICIENT_DATA" for alarm in alarms)
    return json_response(200, {
        "schemaVersion": 1,
        "generatedAt": _now(),
        "overall": overall,
        "summary": {
            "checksPassing": sum(check["status"] == "healthy" for check in checks),
            "checksTotal": len(checks),
            "activeAlarms": active,
            "unknownAlarms": unknown,
            "monitoredAlarms": len(alarms),
        },
        "checks": checks,
        "alarms": alarms,
        "alarmError": alarm_error,
    })
