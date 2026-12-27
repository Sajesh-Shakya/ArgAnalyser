"""Local server: run `uv run python app.py`. It listens on 127.0.0.1 only."""

import hashlib
import json
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from extract import prompts
from extract.llm import AnthropicProvider, LLMUnavailable, Provider
from extract.pipeline import ExtractionError, extract, propose_claim
from extract.schemas import Graph, Thread

HERE = Path(__file__).parent
_ID = json.loads((HERE.parent / "extension/extension-id.json").read_text())["id"]
ORIGIN = f"chrome-extension://{_ID}"
PORT = 8765


class ClaimRequest(BaseModel):
    thread: Thread
    rootId: str | None = None


class AnalyzeRequest(ClaimRequest):
    claim: str = Field(min_length=1, max_length=2000)


def create_app(provider: Provider, cache_dir: Path) -> FastAPI:
    app = FastAPI()

    @app.middleware("http")
    async def extension_only(request: Request, call_next):
        if request.method == "POST" and request.headers.get("origin") != ORIGIN:
            return JSONResponse({"detail": "Origin not allowed."}, status_code=403)
        return await call_next(request)

    app.add_middleware(CORSMiddleware, allow_origins=[ORIGIN], allow_methods=["GET", "POST"],
                       allow_headers=["Content-Type"])
    # Stops a web page from reaching the server through a DNS name that points at 127.0.0.1.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    def cached(kind: str, request: BaseModel, make):
        key = json.dumps([kind, provider.name, prompts.VERSION, request.model_dump()], sort_keys=True)
        path = cache_dir / f"{hashlib.sha256(key.encode()).hexdigest()}.json"
        if path.exists():
            return json.loads(path.read_text())
        try:
            value = make()
        except (ExtractionError, LLMUnavailable) as error:
            raise HTTPException(502, str(error)) from error
        cache_dir.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value))
        return value

    @app.get("/health")
    def health():
        return {"ok": True, "model": provider.name}

    @app.post("/claim")
    def claim(request: ClaimRequest):
        return cached("claim", request, lambda: {
            "claim": propose_claim(request.thread, provider, request.rootId)})

    @app.post("/analyze", response_model=Graph, response_model_exclude_none=True)
    def analyze(request: AnalyzeRequest):
        return cached("analyze", request, lambda: extract(
            request.thread, request.claim, provider, request.rootId
        ).model_dump(by_alias=True, exclude_none=True))

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(AnthropicProvider(), HERE / ".cache"), host="127.0.0.1", port=PORT)
