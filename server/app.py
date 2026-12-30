"""Local server: run `uv run python app.py`. It listens on 127.0.0.1 only."""

import hashlib
import json
import re
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from extract import prompts
from extract.llm import LLMUnavailable, Provider, default_provider
from extract.pipeline import ExtractionError, extract, propose_claim
from extract.schemas import Graph, Thread
from store import LocalStore, Store, default_store

HERE = Path(__file__).parent
_ID = json.loads((HERE.parent / "extension/extension-id.json").read_text())["id"]
ORIGIN = f"chrome-extension://{_ID}"
PORT = 8765
# Firefox gives each install of an extension a random id, so the first one to connect is
# remembered and no other is let in. Web pages cannot send a moz-extension origin.
FIREFOX_UUID_FILE = HERE / "firefox-uuid.txt"
_FIREFOX = re.compile(r"moz-extension://([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})")


def refusal(origin: str | None, uuid_file: Path) -> str | None:
    """Why a request from this origin is turned away, or None to let it in."""
    if origin == ORIGIN:
        return None
    firefox = _FIREFOX.fullmatch(origin or "")
    if not firefox:
        return "Origin not allowed."
    if not uuid_file.exists():
        uuid_file.write_text(firefox[1] + "\n")
    if uuid_file.read_text().strip() == firefox[1]:
        return None
    return ("Origin not allowed: another Firefox add-on connected first. If this one is yours, "
            "delete server/firefox-uuid.txt and try again.")


class ClaimRequest(BaseModel):
    thread: Thread
    rootId: str | None = None


class AnalyzeRequest(ClaimRequest):
    claim: str = Field(min_length=1, max_length=2000)


def claim_basis(request: ClaimRequest) -> dict:
    """What a proposed claim is remembered by. New replies do not ask for a new one, which would
    throw away every judgement made against the old, until the thread has about doubled."""
    thread = request.thread
    if not thread.url:
        return request.model_dump()
    root = next((c.text for c in thread.comments if c.id == request.rootId), None)
    return {"url": thread.url, "title": thread.title, "body": thread.body, "rootId": request.rootId,
            "root": root, "size": len(thread.comments).bit_length()}


def create_app(provider: Provider, cache_dir: Path,
               firefox_uuid_file: Path = FIREFOX_UUID_FILE, store: Store | None = None) -> FastAPI:
    store = store or Store(LocalStore(cache_dir))
    app = FastAPI()

    @app.middleware("http")
    async def extension_only(request: Request, call_next):
        if request.method == "POST":
            detail = refusal(request.headers.get("origin"), firefox_uuid_file)
            if detail:
                return JSONResponse({"detail": detail}, status_code=403)
        return await call_next(request)

    app.add_middleware(CORSMiddleware, allow_origins=[ORIGIN], allow_methods=["GET", "POST"],
                       allow_headers=["Content-Type"])
    # Stops a web page from reaching the server through a DNS name that points at 127.0.0.1.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    def cached(kind: str, basis: dict, make):
        key = hashlib.sha256(json.dumps(
            [kind, provider.name, getattr(provider, "effort", None), prompts.VERSION, basis],
            sort_keys=True).encode()).hexdigest()
        if found := store.get_many([key]):
            return found[key]
        try:
            value = make()
        except (ExtractionError, LLMUnavailable) as error:
            raise HTTPException(502, str(error)) from error
        store.put_many({key: value})
        return value

    @app.get("/health")
    def health():
        return {"ok": True, "model": provider.name}

    @app.post("/claim")
    def claim(request: ClaimRequest):
        return cached("claim", claim_basis(request), lambda: {
            "claim": propose_claim(request.thread, provider, request.rootId)})

    @app.post("/analyze", response_model=Graph, response_model_exclude_none=True)
    def analyze(request: AnalyzeRequest):
        return cached("analyze", request.model_dump(), lambda: extract(
            request.thread, request.claim, provider, request.rootId, memo=store
        ).model_dump(by_alias=True, exclude_none=True))

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(default_provider(), HERE / ".cache", store=default_store(HERE / ".cache")),
                host="127.0.0.1", port=PORT)
