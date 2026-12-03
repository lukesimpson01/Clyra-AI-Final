"""Voice LLM gateway: an OpenAI-compatible endpoint served by this process.

The pipeline's LLM stage always talks to this loopback route. It forwards to the
configured cloud model and, when that account is out of credits or unreachable,
answers from a small local Ollama model instead, so a voice call keeps working.
The local model is picked automatically from what Ollama has installed.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
import uuid
from typing import Any

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from config import load_config

router = APIRouter()

CREDIT = re.compile(
    r"insufficient(?:[_\s-]?(?:balance|quota|credit))|credit(?:s)?(?:\s+are)?\s+(?:exhausted|depleted)"
    r"|billing(?:\s+hard)?\s+limit|payment required|exceeded your current quota",
    re.I,
)
PREFERENCE = [
    r"^qwen3:(?:4b|8b)", r"^qwen2\.5:(?:3b|7b)", r"^llama3\.[123]:(?:3b|8b)", r"^gemma3:(?:4b|12b)",
    r"^phi4-mini", r"^phi4", r"^mistral", r"^gemma3", r"^llama3", r"^qwen", r"^phi3",
]
SKIP = re.compile(r"llava|embed|vision|clip|rerank|whisper|tts|moondream|bakllava", re.I)
_local: dict[str, Any] = {"model": None, "at": 0.0}

USAGE_INGEST_URL = os.environ.get("CLYRA_USAGE_INGEST_URL", "http://127.0.0.1:3000/api/usage/ingest").rstrip("/")


def _provider_for(url: str, kind: str) -> str:
    if kind == "local":
        return "ollama"
    lowered = (url or "").lower()
    if "api.openai.com" in lowered:
        return "openai"
    if "deepseek.com" in lowered:
        return "deepseek"
    if "api.anthropic.com" in lowered:
        return "anthropic"
    if "generativelanguage.googleapis.com" in lowered:
        return "gemini"
    if "openrouter.ai" in lowered:
        return "openrouter"
    return "openai-compatible"


def _usage_payload(usage: Any) -> dict[str, int]:
    usage = usage or {}
    prompt = int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0)
    completion = int(usage.get("completion_tokens") or usage.get("output_tokens") or 0)
    details = usage.get("prompt_tokens_details") or usage.get("input_tokens_details") or {}
    cached = int(details.get("cached_tokens") or details.get("cache_read_input_tokens") or 0)
    return {
        "inputTokens": max(0, prompt - cached),
        "cachedInputTokens": cached,
        "outputTokens": completion,
        "totalTokens": int(usage.get("total_tokens") or 0) or prompt + completion,
    }


def _report_usage(kind: str, url: str, model: str, status: str, usage: Any) -> None:
    """POST one provider call to the Node usage ledger. A daemon thread with a
    short timeout: the report can never stall or fail the voice call."""
    payload = {
        "requestId": f"voice:{uuid.uuid4().hex}",
        "provider": _provider_for(url, kind),
        "model": model or "unknown",
        "feature": "voice-call",
        "status": status,
        "usage": _usage_payload(usage) if usage is not None else {
            "inputTokens": 0, "cachedInputTokens": 0, "outputTokens": 0, "totalTokens": 0,
        },
    }

    def send() -> None:
        try:
            with httpx.Client(timeout=2.0) as client:
                client.post(USAGE_INGEST_URL, json=payload)
        except Exception:
            pass

    threading.Thread(target=send, daemon=True).start()


def _ollama_host() -> str:
    return (os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").rstrip("/")


async def _local_model(client: httpx.AsyncClient) -> str | None:
    if os.environ.get("CLYRA_LOCAL_LLM_ENABLED") == "false":
        return None
    explicit = (os.environ.get("CLYRA_OLLAMA_MODEL") or os.environ.get("CLYRA_LOCAL_MODEL") or "").strip()
    if explicit:
        return explicit
    if time.time() - _local["at"] < 45:
        return _local["model"]
    _local["at"] = time.time()
    try:
        response = await client.get(f"{_ollama_host()}/api/tags", timeout=1.5)
        names = [m.get("name", "") for m in response.json().get("models", []) if m.get("name")]
        usable = [n for n in names if not SKIP.search(n)]
        pick = next((n for pattern in PREFERENCE for n in usable if re.match(pattern, n)), usable[0] if usable else None)
        _local["model"] = pick
    except Exception:
        _local["model"] = None
    return _local["model"]


async def _send(client: httpx.AsyncClient, url: str, key: str, body: dict[str, Any]) -> httpx.Response | None:
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    try:
        request = client.build_request("POST", url, json=body, headers=headers)
        return await client.send(request, stream=True)
    except Exception:
        return None


@router.post("/llm/v1/chat/completions")
async def chat_completions(request: Request) -> Response:
    body: dict[str, Any] = await request.json()
    config = load_config()
    client = httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=8.0))
    attempts: list[tuple[str, str, str, str]] = []
    cloud_key = config.llm_api_key if config.llm_api_key and config.llm_api_key not in ("ollama", "gateway") else ""
    if cloud_key:
        attempts.append(("cloud", f"{config.llm_base_url.rstrip('/')}/chat/completions", cloud_key, body.get("model") or config.llm_model))
    local = await _local_model(client)
    if local:
        attempts.append(("local", f"{_ollama_host()}/v1/chat/completions", "", local))
    if not attempts:
        await client.aclose()
        return JSONResponse({"error": {"message": "No language model is available."}}, status_code=503)

    last: tuple[int, bytes] = (502, b"")
    for kind, url, key, model in attempts:
        payload = {**body, "model": model}
        response = await _send(client, url, key, payload)
        if response is not None and response.status_code == 400 and kind == "local" and payload.get("tools"):
            # Small local models often have no tool support: answer in plain chat.
            try:
                text = (await response.aread()).decode("utf-8", "ignore")
            except Exception:
                text = ""
            await response.aclose()
            if "does not support tools" in text.lower():
                plain = {k: v for k, v in payload.items() if k not in ("tools", "tool_choice")}
                response = await _send(client, url, key, plain)
        if response is None:
            _report_usage(kind, url, model, "error", None)
            continue
        if response.status_code < 400:
            media = response.headers.get("content-type", "text/event-stream" if body.get("stream") else "application/json")
            streaming = bool(body.get("stream"))

            async def iterator(resp=response, used_model=model, is_stream=streaming):
                captured_usage: Any = None
                captured_model = used_model
                try:
                    if is_stream:
                        # The final SSE chunk carries the token accounting; forward
                        # every byte untouched while scanning for it.
                        buffer = b""
                        async for chunk in resp.aiter_raw():
                            buffer += chunk
                            while b"\n" in buffer:
                                line, buffer = buffer.split(b"\n", 1)
                                stripped = line.strip()
                                if not stripped.startswith(b"data:"):
                                    continue
                                data = stripped[5:].strip()
                                if not data or data == b"[DONE]":
                                    continue
                                try:
                                    parsed = json.loads(data)
                                except Exception:
                                    continue
                                if isinstance(parsed, dict) and parsed.get("usage"):
                                    captured_usage = parsed["usage"]
                                    captured_model = parsed.get("model") or used_model
                            yield chunk
                        if buffer:
                            yield buffer
                    else:
                        raw_body = b""
                        async for chunk in resp.aiter_raw():
                            raw_body += chunk
                            yield chunk
                        try:
                            parsed = json.loads(raw_body)
                        except Exception:
                            parsed = {}
                        if isinstance(parsed, dict):
                            captured_usage = parsed.get("usage")
                            captured_model = parsed.get("model") or used_model
                finally:
                    _report_usage(kind, url, captured_model, "success", captured_usage)

            async def closer(resp=response, cl=client):
                await resp.aclose()
                await cl.aclose()
            return StreamingResponse(iterator(), status_code=response.status_code, media_type=media, background=BackgroundTask(closer))
        try:
            raw = await response.aread()
        except Exception:
            raw = b""
        await response.aclose()
        last = (response.status_code, raw)
        _report_usage(kind, url, model, "error", None)
        # Out of credits, rate limited or a provider outage: try the next model.
        if response.status_code in (402, 429) or response.status_code >= 500 or CREDIT.search(raw.decode("utf-8", "ignore")):
            continue
        break
    await client.aclose()
    return Response(content=last[1], status_code=last[0], media_type="application/json")
