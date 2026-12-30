"""Where finished work is kept, so that a thread is not paid for twice.

Local files always. Firestore too when there is a key for it, so the work outlives this folder
and this machine. Only public comment text and the model's answers are stored: the user's
changes to a result stay in the browser.
"""

import json
import logging
import os
import time
from pathlib import Path

log = logging.getLogger(__name__)

COLLECTION = "cache"
KEY_FILE = Path(__file__).parent / "firebase-key.json"


class LocalStore:
    def __init__(self, folder: Path):
        self.folder = folder

    def get_many(self, keys: list[str]) -> dict[str, dict]:
        paths = {key: self.folder / f"{key}.json" for key in keys}
        return {key: json.loads(path.read_text()) for key, path in paths.items() if path.exists()}

    def put_many(self, values: dict[str, dict]) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        for key, value in values.items():
            (self.folder / f"{key}.json").write_text(json.dumps(value))


class FirestoreStore:
    """One document a key. The value is kept as JSON text, so Firestore's rules about nested
    arrays and field names never apply to it."""

    def __init__(self, client):
        self.client = client

    def _document(self, key: str):
        return self.client.collection(COLLECTION).document(key)

    def get_many(self, keys: list[str]) -> dict[str, dict]:
        found = self.client.get_all([self._document(k) for k in keys], retry=None, timeout=5)
        return {doc.id: json.loads(doc.to_dict()["json"]) for doc in found if doc.exists}

    def put_many(self, values: dict[str, dict]) -> None:
        items = list(values.items())
        for start in range(0, len(items), 400):  # a batch takes at most 500 writes
            batch = self.client.batch()
            for key, value in items[start : start + 400]:
                batch.set(self._document(key), {"json": json.dumps(value)})
            batch.commit(retry=None, timeout=5)


class Store:
    """Local first, then the shared copy. The shared one is a convenience: when it fails, the
    analysis carries on and it is left alone for a minute."""

    PAUSE = 60

    def __init__(self, local, shared=None):
        self.local, self.shared = local, shared
        self._resume = 0.0

    def _try(self, action, fallback):
        if self.shared is None or time.monotonic() < self._resume:
            return fallback
        try:
            return action()
        except Exception as error:  # network, credentials, quota: none of them may stop a result
            log.warning("Firestore unavailable: %s", error)
            self._resume = time.monotonic() + self.PAUSE
            return fallback

    def get_many(self, keys: list[str]) -> dict[str, dict]:
        found = self.local.get_many(keys)
        if missing := [k for k in keys if k not in found]:
            fetched = self._try(lambda: self.shared.get_many(missing), {})
            if fetched:
                self.local.put_many(fetched)
                found.update(fetched)
        return found

    def put_many(self, values: dict[str, dict]) -> None:
        self.local.put_many(values)
        self._try(lambda: self.shared.put_many(values), None)


def default_store(folder: Path) -> Store:
    """With Firestore when server/firebase-key.json is there, or the emulator is named."""
    shared = None
    if os.environ.get("FIRESTORE_EMULATOR_HOST"):
        from google.cloud import firestore
        shared = FirestoreStore(firestore.Client(project=os.environ.get("GOOGLE_CLOUD_PROJECT", "demo-arg")))
    elif KEY_FILE.exists():
        from google.cloud import firestore
        shared = FirestoreStore(firestore.Client.from_service_account_json(str(KEY_FILE)))
    log.warning("Shared cache: %s", "Firestore" if shared else "off (local files only)")
    return Store(LocalStore(folder), shared)
