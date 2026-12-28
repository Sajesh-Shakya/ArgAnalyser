"""The LLM provider behind one method, so it can be swapped."""

import os
import threading
from typing import Protocol, TypeVar

import anthropic
from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)

DEFAULT_MODEL = "claude-opus-5-6"


class LLMReplyError(Exception):
    """The model answered, but not usably. Worth one retry."""


class LLMUnavailable(Exception):
    """The model could not be reached (no credentials, API error). Not retried here."""


class Provider(Protocol):
    name: str

    def complete(self, system: str, prompt: str, schema: type[T]) -> T: ...


class AnthropicProvider:
    def __init__(self, model: str | None = None):
        self.name = model or os.environ.get("ANALYZER_MODEL", DEFAULT_MODEL)
        self._client = None
        self._lock = threading.Lock()

    def client(self):
        # One for all threads: separate clients would each try to refresh an expired
        # sign-in with the same single-use token.
        with self._lock:
            if self._client is None:
                self._client = anthropic.Anthropic()
            return self._client

    def complete(self, system: str, prompt: str, schema: type[T]) -> T:
        extra = {}
        if self.name.startswith(("claude-opus-5", "claude-sonnet-5")):
            # A declined request is re-run on a fallback model in the same call.
            extra = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
        try:
            response = self.client().beta.messages.parse(
                model=self.name,
                max_tokens=16000,
                system=system,
                messages=[{"role": "user", "content": prompt}],
                output_format=schema,
                output_config={"effort": "medium"},
                **extra,
            )
        except anthropic.APIError as error:
            raise LLMUnavailable(f"Claude API error: {error.message}") from error
        except ValueError as error:  # includes pydantic.ValidationError
            raise LLMReplyError(f"reply did not match the schema: {error}") from error
        except (TypeError, anthropic.AnthropicError) as error:
            if "auth" not in str(error).lower():
                raise
            raise LLMUnavailable(
                "No Claude API credentials. Run `ant auth login` or set ANTHROPIC_API_KEY, "
                "then restart the server."
            ) from error
        if response.stop_reason != "end_turn" or response.parsed_output is None:
            raise LLMReplyError(f"no usable output (stop_reason: {response.stop_reason})")
        return response.parsed_output
