"""The only REST call in the package.

It posts to the public info URL from config. Tests pass their own
poster so this function does not run.
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Mapping
from typing import Any

from pb_engine.config import INFO_URL

_RETRYABLE = frozenset({500, 502, 503, 504})
_ATTEMPTS = 2
_PAUSE_S = 0.4


def post_json(url: str, body: Mapping[str, Any], timeout: float = 8.0) -> Any:
    if url != INFO_URL:
        raise ValueError("public info url only")
    payload = json.dumps(dict(body), separators=(",", ":")).encode()
    request = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    for attempt in range(_ATTEMPTS):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                raw = response.read()
            return json.loads(raw.decode())
        except urllib.error.HTTPError as exc:
            if exc.code not in _RETRYABLE or attempt + 1 == _ATTEMPTS:
                raise RuntimeError(f"info http {exc.code}") from None
            sys.stderr.write(f"info http {exc.code}. retrying.\n")
            time.sleep(_PAUSE_S)
        except (TimeoutError, urllib.error.URLError):
            if attempt + 1 == _ATTEMPTS:
                raise RuntimeError("info http timed out") from None
            sys.stderr.write("info http timed out. retrying.\n")
            time.sleep(_PAUSE_S)
    raise RuntimeError("info http failed")
