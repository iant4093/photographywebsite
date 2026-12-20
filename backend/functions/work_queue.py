"""Album continuation work always goes to the dedicated album work queue."""
import os


def queue_url():
    # Every sender's template entry supplies ALBUM_WORK_QUEUE_URL; an empty
    # value makes the caller's send fail rather than reach another queue.
    return os.environ.get("ALBUM_WORK_QUEUE_URL", "").strip()
