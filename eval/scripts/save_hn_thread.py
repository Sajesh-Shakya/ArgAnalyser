"""Save a Hacker News thread as a Thread JSON test input. Usernames are replaced.

    python3 eval/scripts/save_hn_thread.py ITEM_ID [ITEM_ID ...]
"""

import html
import json
import re
import sys
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "threads"


def plain(text):
    text = re.sub(r"<p>", "\n\n", text or "")
    return html.unescape(re.sub(r"<[^>]+>", "", text)).strip()


def save(item_id):
    with urllib.request.urlopen(f"https://hn.algolia.com/api/v1/items/{int(item_id)}") as reply:
        item = json.load(reply)
    authors, comments = {}, []

    def walk(children, parent):
        for c in children:
            text = plain(c.get("text"))
            own = str(c["id"])
            if text:
                author = authors.setdefault(c.get("author"), f"user{len(authors) + 1}")
                comments.append({"id": own, "parentId": parent, "author": author, "text": text})
            walk(c.get("children", []), own if text else parent)

    walk(item["children"], None)
    thread = {"source": "hackernews", "url": f"https://news.ycombinator.com/item?id={item['id']}",
              "title": item["title"], "comments": comments, "truncated": len(comments) > 150}
    thread["comments"] = comments[:150]
    path = OUT / f"hn_{item['id']}.json"
    path.write_text(json.dumps(thread, indent=1) + "\n")
    print(f"{path.name}: {len(thread['comments'])} comments, {item['title']}")


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        save(arg)
