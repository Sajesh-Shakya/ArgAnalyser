from types import SimpleNamespace

import anthropic
import pytest

from extract.llm import (AnthropicProvider, FetchProvider, LLMReplyError, LLMUnavailable,
                         default_provider)


def test_all_calls_share_one_client(monkeypatch):
    """A client per call makes parallel batches race to refresh the same sign-in token."""
    made = []

    def client():
        reply = SimpleNamespace(stop_reason="end_turn", parsed_output="ok")
        messages = SimpleNamespace(parse=lambda **kwargs: reply)
        made.append(SimpleNamespace(beta=SimpleNamespace(messages=messages)))
        return made[-1]

    monkeypatch.setattr(anthropic, "Anthropic", client)
    provider = AnthropicProvider()
    provider.complete("system", "one", object)
    provider.complete("system", "two", object)
    assert len(made) == 1


def fetch_reply(monkeypatch, **choice):
    message = SimpleNamespace(parsed=choice.pop("parsed", None))
    reply = SimpleNamespace(choices=[SimpleNamespace(message=message, **choice)])
    provider = FetchProvider("asi1-mini")
    completions = SimpleNamespace(parse=lambda **kwargs: reply)
    monkeypatch.setattr(provider, "client",
                        lambda: SimpleNamespace(chat=SimpleNamespace(completions=completions)))
    return provider.complete("system", "prompt", object)


def test_fetch_returns_the_parsed_reply(monkeypatch):
    assert fetch_reply(monkeypatch, parsed="ok", finish_reason="stop") == "ok"


def test_a_cut_off_fetch_reply_is_not_used(monkeypatch):
    with pytest.raises(LLMReplyError):
        fetch_reply(monkeypatch, parsed="half", finish_reason="length")


def test_a_missing_fetch_key_is_explained(monkeypatch):
    monkeypatch.delenv("ASI_ONE_API_KEY", raising=False)
    with pytest.raises(LLMUnavailable, match="ASI_ONE_API_KEY"):
        FetchProvider("asi1-mini").complete("system", "prompt", object)


@pytest.mark.parametrize("model, kind", [("asi1-mini", FetchProvider), ("claude-opus-5-6", AnthropicProvider)])
def test_the_model_name_picks_the_provider(monkeypatch, model, kind):
    monkeypatch.setenv("ANALYZER_MODEL", model)
    provider = default_provider()
    assert type(provider) is kind and provider.name == model
