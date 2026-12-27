"""Record real model replies once, then replay them in tests without a key."""

import hashlib
import json
from pathlib import Path


class ReplayProvider:
    def __init__(self, path: Path, inner=None):
        self.path, self.inner = path, inner
        self.replies = json.loads(path.read_text()) if path.exists() else {}
        self.name = inner.name if inner else "replay"

    def complete(self, system, prompt, schema):
        key = hashlib.sha256(f"{schema.__name__}\n{system}\n{prompt}".encode()).hexdigest()
        if key not in self.replies:
            if self.inner is None:
                raise KeyError("no recorded reply; run eval/scripts/record_replies.py again")
            self.replies[key] = self.inner.complete(system, prompt, schema).model_dump()
            self.path.write_text(json.dumps(self.replies, indent=1) + "\n")
        return schema.model_validate(self.replies[key])
