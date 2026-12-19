"""Cheap, coalescible refresh requests for materialized random-photo decks.

Requests share the public refresh queue with cache invalidations. Its worker
collapses every request in a batch into one asynchronous pool rebuild.
"""

import json
import logging
import os

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError


logger = logging.getLogger("photography_api.random_pool_refresh")
RANDOM_PHOTO_REFRESH_KIND = "random-photo-refresh"
_sqs = None


def _client():
    global _sqs
    if _sqs is None:
        _sqs = boto3.client(
            "sqs",
            config=Config(
                connect_timeout=2,
                read_timeout=4,
                retries={"mode": "standard", "max_attempts": 2},
            ),
        )
    return _sqs


def request_random_photo_pool_refresh():
    queue_url = os.environ.get("CACHE_INVALIDATION_QUEUE_URL", "").strip()
    if not queue_url:
        # The hourly reconciliation schedule still rebuilds the pools.
        return False
    try:
        _client().send_message(
            QueueUrl=queue_url,
            DelaySeconds=10,
            MessageBody=json.dumps(
                {"version": 1, "kind": RANDOM_PHOTO_REFRESH_KIND},
                separators=(",", ":"),
            ),
        )
        return True
    except (BotoCoreError, ClientError) as error:
        logger.error("random_pool_refresh_dispatch_failed error_type=%s", type(error).__name__)
        return False


def reset_random_pool_refresh_client_for_tests():
    global _sqs
    _sqs = None
