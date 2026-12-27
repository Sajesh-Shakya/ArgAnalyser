"""A scripted stand-in for the LLM. Its replies are written here, not recorded."""

import json

from extract.llm import LLMReplyError


def payload_of(prompt):
    return json.loads(prompt.split("<thread_data>\n", 1)[1].split("\n</thread_data>", 1)[0])


class FakeProvider:
    name = "fake"

    def __init__(self, parent=None, claim=None, duplicates=(), faults=()):
        self.parent, self.claim = parent or {}, claim or {}
        self.duplicates, self.faults = list(duplicates), list(faults)
        self.calls = []

    def payloads(self, schema_name):
        return [payload_of(p) for _, p, s in self.calls if s == schema_name]

    def complete(self, system, prompt, schema):
        self.calls.append((system, prompt, schema.__name__))
        fault = self.faults.pop(0) if self.faults else None
        if fault == "invalid":
            raise LLMReplyError("not the requested shape")
        data = payload_of(prompt)
        if schema.__name__ == "Claim":
            return schema(claim="Proposed claim.")
        if schema.__name__ == "DuplicateGroups":
            offered = [{c["id"] for c in group} for group in data["groups"]]
            return schema(groups=[d for d in self.duplicates if any(set(d) <= o for o in offered)])
        rows = []
        for item in data["comments"]:
            table = self.claim if item["target"] == "claim" and item["parent"] else self.parent
            rows.append({"id": item["id"], "relation": table.get(item["id"], "none"), "rationale": "r"})
        if fault == "unknown_id":
            rows.append({"id": "nope", "relation": "support", "rationale": "r"})
        if fault == "missing_id":
            rows = rows[1:]
        return schema(results=rows)
