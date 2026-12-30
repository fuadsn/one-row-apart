"""Minimal xAI Chat Completions client with an injectable HTTP transport."""

import json
import os
from collections.abc import Callable
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ENDPOINT = "https://api.x.ai/v1/chat/completions"
DEFAULT_MODEL = "grok-4.7"
Transport = Callable[[Request], dict]


class APIError(RuntimeError):
    pass


def model_name() -> str:
    return os.environ.get("ONE_ROW_APART_MODEL") or DEFAULT_MODEL


def post_json(request: Request) -> dict:
    try:
        with urlopen(request, timeout=45) as response:
            body = response.read(512 * 1024 + 1)
        if len(body) > 512 * 1024:
            raise APIError("xAI response exceeded 512 KiB")
        return json.loads(body)
    except HTTPError as exc:
        raise APIError(f"xAI returned HTTP {exc.code} ({exc.reason})") from exc
    except (URLError, TimeoutError, HTTPException, OSError) as exc:
        raise APIError(f"could not reach xAI: {exc}") from exc
    except ValueError as exc:
        raise APIError("xAI returned invalid JSON") from exc


def chat(payload: dict, transport: Transport = post_json) -> dict:
    key = os.environ.get("XAI_API_KEY")
    if not key:
        raise APIError("set XAI_API_KEY to call xAI")
    request = Request(ENDPOINT, data=json.dumps(payload, allow_nan=False).encode(),
                      headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    return assistant_message(transport(request))


def assistant_message(response: dict) -> dict:
    try:
        message = response["choices"][0]["message"]
    except (KeyError, IndexError, TypeError) as exc:
        raise APIError("xAI response is missing choices[0].message") from exc
    if not isinstance(message, dict) or message.get("role") != "assistant":
        raise APIError("expected an assistant message from xAI")
    if message.get("refusal"):
        raise APIError("xAI declined the request")
    return message
