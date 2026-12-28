from types import SimpleNamespace

import anthropic

from extract.llm import AnthropicProvider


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
