"""Direct OpenAI and Anthropic calls with the operator's own server-side key.

Provider response bodies are never stored or returned: they can echo parts of
the key or the request.
"""
import json
from concurrent.futures import ThreadPoolExecutor
from time import monotonic

import httpx

PROVIDERS = {"openai": "gpt-6.1-sol", "anthropic": "claude-sonnet-5-6"}  # default models
OPENAI_URL = "https://api.openai.com/v1/responses"
ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
MAX_ROUNDS = 6
MAX_OUTPUT_TOKENS = 4000
# Lets a caller stop waiting at its deadline; httpx limits only each read.
_calls = ThreadPoolExecutor(max_workers=8, thread_name_prefix="talk-ai")


class ProviderError(Exception):
    def __init__(self, code, status=None):
        super().__init__(code)
        self.code, self.status = code, status


def config(settings):
    """(provider, model, key) or None while the service is not configured."""
    provider = (settings.talk_to_data_provider or "").strip().lower()
    secret = settings.talk_to_data_api_key
    key = secret.get_secret_value().strip() if secret else ""
    if provider not in PROVIDERS or not key:
        return None
    return provider, (settings.talk_to_data_model or "").strip() or PROVIDERS[provider], key


def post(url, headers, body, timeout):
    """The single outbound call; tests replace it with a simulated service."""
    try:
        response = httpx.post(url, headers=headers, json=body, timeout=timeout)
    except httpx.TimeoutException:
        raise ProviderError("provider_timeout") from None
    except (httpx.HTTPError, ValueError):
        raise ProviderError("provider_unreachable") from None
    if response.status_code != 200:
        code = ("provider_rejected_key" if response.status_code in (401, 403) else
                "provider_rate_limited" if response.status_code == 429 else "provider_error")
        raise ProviderError(code, response.status_code)
    try:
        return response.json()
    except ValueError:
        raise ProviderError("provider_invalid_reply", 200) from None


def _remaining(deadline):
    left = deadline - monotonic()
    if left <= 1:
        raise ProviderError("provider_timeout")
    return left


def _send(url, headers, body, deadline):
    left = _remaining(deadline)
    try:
        return _calls.submit(post, url, headers, body, left).result(timeout=left)
    except TimeoutError:
        raise ProviderError("provider_timeout") from None


def _arguments(raw):
    try:
        value = json.loads(raw or "{}")
    except (ValueError, TypeError):
        return {}
    return value if isinstance(value, dict) else {}


def _openai(model, key, system, history, question, tools, execute, deadline):
    items = []
    for earlier_question, earlier_answer in history:
        items += [{"role": "user", "content": earlier_question},
                  {"role": "assistant", "content": earlier_answer}]
    items.append({"role": "user", "content": question})
    declared = [{"type": "function", "name": t["name"], "description": t["description"],
                 "parameters": t["parameters"], "strict": False} for t in tools]
    for _ in range(MAX_ROUNDS):
        body = dict(model=model, instructions=system, input=items, store=False,
                    include=["reasoning.encrypted_content"], max_output_tokens=MAX_OUTPUT_TOKENS)
        if declared:
            body["tools"] = declared
        reply = _send(OPENAI_URL, {"Authorization": f"Bearer {key}"}, body, deadline)
        if reply.get("status") == "incomplete":
            raise ProviderError("provider_reply_incomplete")
        output = reply.get("output") or []
        calls = [item for item in output if item.get("type") == "function_call"]
        if not calls:
            return "".join(part.get("text", "") for item in output if item.get("type") == "message"
                           for part in item.get("content") or [] if part.get("type") == "output_text")
        items += output
        for call in calls:
            result, _ok = execute(call.get("name"), _arguments(call.get("arguments")))
            items.append({"type": "function_call_output", "call_id": call.get("call_id"), "output": result})
    raise ProviderError("too_many_lookups")


def _anthropic(model, key, system, history, question, tools, execute, deadline):
    messages = []
    for earlier_question, earlier_answer in history:
        messages += [{"role": "user", "content": earlier_question},
                     {"role": "assistant", "content": earlier_answer}]
    messages.append({"role": "user", "content": question})
    declared = [{"name": t["name"], "description": t["description"], "input_schema": t["parameters"]}
                for t in tools]
    headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
    for _ in range(MAX_ROUNDS):
        body = dict(model=model, system=system, messages=messages, max_tokens=MAX_OUTPUT_TOKENS)
        if declared:
            body["tools"] = declared
        reply = _send(ANTHROPIC_URL, headers, body, deadline)
        if reply.get("stop_reason") == "max_tokens":
            raise ProviderError("provider_reply_incomplete")
        content = reply.get("content") or []
        calls = [block for block in content if block.get("type") == "tool_use"]
        if not calls:
            return "".join(block.get("text", "") for block in content if block.get("type") == "text")
        results = []
        for call in calls:
            result, ok = execute(call.get("name"), call.get("input") if isinstance(call.get("input"), dict) else {})
            results.append({"type": "tool_result", "tool_use_id": call.get("id"), "content": result,
                            **({} if ok else {"is_error": True})})
        messages += [{"role": "assistant", "content": content}, {"role": "user", "content": results}]
    raise ProviderError("too_many_lookups")


def answer(provider, model, key, *, system, history, question, tools, execute, deadline):
    """Final answer text. `execute(name, args)` returns (result text, succeeded)."""
    run = _openai if provider == "openai" else _anthropic
    try:
        text = run(model, key, system, history, question, tools, execute, deadline).strip()
    except (AttributeError, TypeError, KeyError):
        raise ProviderError("provider_invalid_reply") from None
    if not text:
        raise ProviderError("provider_invalid_reply")
    return text[:20000]
