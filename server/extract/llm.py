"""The LLM provider behind one method, so it can be swapped."""

import os
import threading
from pathlib import Path
from typing import Protocol, TypeVar

import anthropic
import openai
from dotenv import load_dotenv
from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)

load_dotenv(Path(__file__).parents[1] / ".env")  # keys; real environment variables win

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
        self.effort = os.environ.get("ANALYZER_EFFORT", "medium")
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
                output_config={"effort": self.effort},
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


class FetchProvider:
    """Fetch.ai's ASI:One models, through their OpenAI-compatible API."""

    def __init__(self, model: str):
        self.name = model
        # At its own default, asi1 takes a minute or more a thread. "low" takes
        # 7 s for 71 comments where "medium" takes 18, and agrees with the labels almost as often.
        self.effort = os.environ.get("ANALYZER_EFFORT", "low")
        self._client = None
        self._lock = threading.Lock()

    def client(self):
        with self._lock:
            if self._client is None:
                key = os.environ.get("ASI_ONE_API_KEY")
                if not key:
                    raise LLMUnavailable("No Fetch.ai key. Put ASI_ONE_API_KEY=... in server/.env, "
                                         "then restart the server.")
                # Now and then a reply runs on for a minute; at low effort a normal one takes under
                # ten seconds, so it is cut off and asked for again (the client retries twice).
                self._client = openai.OpenAI(api_key=key, base_url="https://api.asi1.ai/v1",
                                             timeout=20 if self.effort == "low" else 120)
            return self._client

    def complete(self, system: str, prompt: str, schema: type[T]) -> T:
        try:
            response = self.client().chat.completions.parse(
                model=self.name,
                max_tokens=4000 if self.effort == "low" else 16000,
                reasoning_effort=self.effort,
                messages=[{"role": "system", "content": system},
                          {"role": "user", "content": prompt}],
                response_format=schema,
            )
        except (openai.LengthFinishReasonError, openai.ContentFilterFinishReasonError) as error:
            raise LLMReplyError(f"no usable output: {error}") from error
        except openai.APIError as error:
            raise LLMUnavailable(f"Fetch.ai API error: {error.message}") from error
        except ValueError as error:  # includes pydantic.ValidationError
            raise LLMReplyError(f"reply did not match the schema: {error}") from error
        choice = response.choices[0] if response.choices else None
        if choice is None or choice.finish_reason != "stop" or choice.message.parsed is None:
            raise LLMReplyError("no usable output")
        return choice.message.parsed


def default_provider() -> Provider:
    """The model named by ANALYZER_MODEL: "asi1..." is Fetch.ai, anything else is Claude."""
    model = os.environ.get("ANALYZER_MODEL", DEFAULT_MODEL)
    return FetchProvider(model) if model.startswith("asi1") else AnthropicProvider(model)
