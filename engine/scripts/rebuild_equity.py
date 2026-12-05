#!/usr/bin/env python3
"""Rebuild the paper book from gated closes. See pb_engine.rebuild_equity."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pb_engine.rebuild_equity import main

if __name__ == "__main__":
    raise SystemExit(main())
