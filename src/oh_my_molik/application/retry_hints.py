"""Safe wire hints from an already-selected in-process recovery deadline."""

import math

# A missing hint is safer than shortening a deadline the browser cannot represent.
_MAX_SAFE_SECONDS = (2**53 - 1) // 1000


def retry_after_value(deadline: float | None, *, now: float) -> str | None:
    """Return rounded-up delta-seconds, never a raw upstream header or estimate."""
    if deadline is None or not math.isfinite(deadline) or not math.isfinite(now):
        return None
    remaining = deadline - now
    if not math.isfinite(remaining) or not 0 < remaining <= _MAX_SAFE_SECONDS:
        return None
    return str(math.ceil(remaining))
