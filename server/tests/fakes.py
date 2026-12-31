"""A scripted stand-in for the LLM. Its replies are written here, not recorded."""

import json

from extract.llm import LLMReplyError


def payload_of(prompt):
    return json.loads(prompt.split("<thread_data>\n", 1)[1].split("\n</thread_data>", 1)[0])


class FakeProvider:
    name = "fake"

    def __init__(self, parent=None, claim=None, duplicates=(), faults=(), backing=None, unread=()):
        self.parent, self.claim = parent or {}, claim or {}
        self.backing = backing or {}
        self.unread = set(unread)
        self.duplicates, self.faults = list(duplicates), list(faults)
        self.calls, self.reading_calls = [], []
        self.silent = False  # answer the matching calls with nothing
        self.real = {}  # number the model sees -> comment id, when a test uses ids

    def number(self, thread):
        self.real = {str(n): c.id for n, c in enumerate(thread.comments, 1)}

    def payloads(self, schema_name):
        return [payload_of(p) for _, p, s in self.calls if s == schema_name]

    def complete(self, system, prompt, schema):
        if schema.__name__ == "Readings":  # asked alongside the relations, so faults pass it by
            self.reading_calls.append((system, prompt, schema.__name__))
            return schema(results=[
                {"id": c["id"], "point": f"Point of {c['comment']}",
                 "backing": self.backing.get(self.real.get(c["id"], c["id"]), "reason")}
                for c in payload_of(prompt)["comments"]
                if self.real.get(c["id"], c["id"]) not in self.unread])
        self.calls.append((system, prompt, schema.__name__))
        fault = self.faults.pop(0) if self.faults else None
        if fault == "invalid":
            raise LLMReplyError("not the requested shape")
        data = payload_of(prompt)
        if schema.__name__ == "Claim":
            return schema(claim="Proposed claim.")
        if schema.__name__ == "Titles":
            return schema(arguments=[f"Point {n + 1}" for n in range(len(self.duplicates))])
        if schema.__name__ == "Assignments":
            return schema(results=[] if self.silent else [
                {"id": c["id"], "argument": next((n for n, d in enumerate(self.duplicates, 1)
                                                  if self.real.get(c["id"], c["id"]) in d), 0)}
                for c in data["comments"]])
        rows = []
        for item in data["comments"]:
            name = self.real.get(item["id"], item["id"])
            parent, claim = self.parent.get(name, "none"), self.claim.get(name, "none")
            if not item["parent"]:  # top level: "parent" in a test means the claim
                parent, claim = "none", parent
            rows.append({"id": item["id"], "to_parent": parent, "to_claim": claim, "rationale": "r"})
        if fault == "unknown_id":
            rows.append({"id": "nope", "to_parent": "none", "to_claim": "support", "rationale": "r"})
        if fault == "missing_id":
            rows = rows[1:]
        return schema(results=rows)
