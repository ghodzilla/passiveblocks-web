#!/usr/bin/env python3
"""Export rules registry to JSON for UI consumption."""

import json
import sys
from pathlib import Path

# Add src to path
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

from pb_engine.rules import RULES

def main() -> None:
    """Export rules to JSON."""
    output = {
        rule_id: {
            "id": rule.id,
            "description": rule.description,
            "value": rule.value,
            "unit": rule.unit,
            "source": rule.source,
            "effective_from": rule.effective_from.isoformat(),
            "version": rule.version,
        }
        for rule_id, rule in RULES.items()
    }
    
    # Write to lib/hyperliquid/rules.json
    out_path = Path(__file__).parent.parent.parent / "lib" / "hyperliquid" / "rules.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, indent=2))
    print(f"Exported {len(output)} rules to {out_path}")

if __name__ == "__main__":
    main()
