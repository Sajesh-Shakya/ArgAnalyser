"""Save threads and make blank sheets for hand-labelling them (PLAN.md M5). Calls no model.

    python3 eval/scripts/make_label_sheets.py ITEM_ID [ITEM_ID ...]

Threads go in eval/labels/, apart from eval/threads/, so that recording replies
never runs the model on a thread before it has been labelled. Existing sheets are
left alone.
"""

import csv
import json
import sys
from pathlib import Path

import save_hn_thread

LABELS = Path(__file__).resolve().parents[1] / "labels"


def cell(text):
    """Stop a spreadsheet running untrusted text as a formula."""
    return "'" + text if text.startswith(("=", "+", "-", "@", "\t", "\r", "\n")) or \
        text.lstrip().startswith(("=", "+", "-", "@")) else text


def sheet(item_id):
    out = LABELS / f"hn_{int(item_id)}.csv"
    if out.exists():
        print(f"{out.name}: already there, not overwritten")
        return
    save_hn_thread.save(item_id)
    comments = json.loads((LABELS / f"hn_{int(item_id)}.json").read_text())["comments"]
    depth = {}
    with out.open("w", newline="", encoding="utf-8-sig") as file:  # the BOM is for Excel
        writer = csv.writer(file)
        writer.writerow(["id", "depth", "replies_to", "author", "text", "target", "relation"])
        for c in comments:  # saved parent-first, so the parent's depth is known
            depth[c["id"]] = depth[c["parentId"]] + 1 if c["parentId"] else 0
            writer.writerow([c["id"], depth[c["id"]], c["parentId"] or "claim",
                             cell(c["author"]), cell(c["text"]), "", ""])


if __name__ == "__main__":
    LABELS.mkdir(exist_ok=True)
    save_hn_thread.OUT = LABELS
    for arg in sys.argv[1:]:
        sheet(arg)
