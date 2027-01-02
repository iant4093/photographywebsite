"""How a file on the normal site maps to this server's copy of it."""

import hashlib

VIDEO_HEIGHTS = (360, 720, 1080)


def photo_sizes(image):
    """{small, medium, large: address}. Photos without previews use their own file."""
    previews = {item.get("width"): item.get("url") for item in image.get("previewSrcSet") or [] if isinstance(item, dict)}
    small = previews.get(640) or image.get("thumbnailUrl") or image.get("url")
    large = previews.get(1920) or image.get("url")
    return {"small": small, "medium": previews.get(1440) or large, "large": large}


def stored_key(address, kind, how):
    return hashlib.sha256(address.encode("utf-8")).hexdigest()[:24] + ("" if kind == "web" and how == "image" else f"-{how}" if isinstance(how, int) else "-full")
