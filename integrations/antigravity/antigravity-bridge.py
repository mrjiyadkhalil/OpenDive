"""
OpenDive -> Google Antigravity Local Bridge (OpenAI-compatible server with Vision & Tool-Calling)

Lets OpenDive connect to Google Antigravity / Gemini via:
  Settings -> Your AI -> Switch -> Your own server -> http://127.0.0.1:8765/v1

Requirements:
  pip install fastapi uvicorn google-genai   # recommended for full Vision + Tool-Calling
  # or: pip install fastapi uvicorn google-antigravity
  set GEMINI_API_KEY=your_api_key_here
Run:
  python integrations/antigravity/antigravity-bridge.py
"""
import base64
import json
import os
import re
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import uvicorn

try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:
    genai = None
    genai_types = None

try:
    from google.antigravity import Agent, LocalAgentConfig
except ImportError:
    Agent = None
    LocalAgentConfig = None

app = FastAPI(title="OpenDive Antigravity Bridge")
DEFAULT_GEMINI_MODEL = os.environ.get("OPENDIVE_BRIDGE_MODEL", "gemini-2.5-flash")


class ChatRequest(BaseModel):
    model: str = "antigravity-agent"
    messages: List[Dict[str, Any]]
    tools: Optional[List[Dict[str, Any]]] = None
    stream: Optional[bool] = False


@app.get("/v1/models")
async def list_models():
    return {
        "object": "list",
        "data": [
            {
                "id": "antigravity-agent",
                "object": "model",
                "created": int(time.time()),
                "owned_by": "google-antigravity",
                "vision": True,
            }
        ],
    }


def _decode_data_url(url: str):
    match = re.match(r"^data:([^;]+);base64,(.+)$", url, re.DOTALL)
    if not match:
        return None, None
    return match.group(1), base64.b64decode(match.group(2))


def _extract_tool_call_from_text(text: str) -> Optional[Dict[str, Any]]:
    cleaned = text.strip()
    m = re.search(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", cleaned)
    candidate = m.group(1) if m else cleaned
    if not candidate.startswith("{"):
        return None
    try:
        parsed = json.loads(candidate)
        if isinstance(parsed, dict) and isinstance(parsed.get("steps"), list):
            return {
                "id": f"call_{uuid.uuid4().hex[:12]}",
                "type": "function",
                "function": {
                    "name": "desktop",
                    "arguments": json.dumps({"steps": parsed["steps"]}),
                },
            }
    except Exception:
        pass
    return None


async def _run_with_genai(req: ChatRequest) -> Dict[str, Any]:
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    client = genai.Client(api_key=api_key)
    system_parts: List[str] = []
    contents: List[Any] = []

    for m in req.messages:
        role = m.get("role", "user")
        content = m.get("content", "")
        if role == "system":
            if isinstance(content, str):
                system_parts.append(content)
            continue
        if role == "tool":
            contents.append(f"[tool result]: {content}")
            continue

        parts: List[Any] = []
        if isinstance(content, str) and content:
            parts.append(genai_types.Part.from_text(text=content))
        elif isinstance(content, list):
            for item in content:
                if not isinstance(item, dict):
                    continue
                if item.get("type") == "text" and item.get("text"):
                    parts.append(genai_types.Part.from_text(text=item["text"]))
                elif item.get("type") == "image_url":
                    url = (item.get("image_url") or {}).get("url", "")
                    mime, raw = _decode_data_url(url)
                    if mime and raw:
                        parts.append(genai_types.Part.from_bytes(data=raw, mime_type=mime))

        if parts:
            contents.append(
                genai_types.Content(
                    role="model" if role == "assistant" else "user",
                    parts=parts,
                )
            )

    tool_hint = ""
    if req.tools:
        tool_hint = (
            "\nWhen you want to perform desktop actions, reply ONLY with a JSON object "
            'like {"steps":[{"action":"click","x":500,"y":500,"effect":"none"}]}. '
            "Otherwise reply in plain text."
        )

    config = genai_types.GenerateContentConfig(
        system_instruction=("\n".join(system_parts) + tool_hint).strip() or None
    )
    response = client.models.generate_content(
        model=DEFAULT_GEMINI_MODEL,
        contents=contents,
        config=config,
    )
    reply = (response.text or "").strip()
    tool_call = _extract_tool_call_from_text(reply) if req.tools else None
    if tool_call:
        return {"role": "assistant", "content": None, "tool_calls": [tool_call]}
    return {"role": "assistant", "content": reply}


async def _run_with_antigravity_sdk(req: ChatRequest) -> Dict[str, Any]:
    parts: List[str] = []
    for m in req.messages:
        role = m.get("role", "user")
        content = m.get("content", "")
        if isinstance(content, list):
            text_chunks = [
                c.get("text", "")
                for c in content
                if isinstance(c, dict) and c.get("type") == "text"
            ]
            content = "\n".join(text_chunks)
        parts.append(f"[{role}]: {content}")
    prompt = "\n".join(parts)

    sys_inst = "You are connected to OpenDive desktop agent. Reply concisely in the exact format requested."
    if req.tools:
        sys_inst += (
            ' To perform desktop actions, reply ONLY with JSON: {"steps":[...]}.'
        )
    config = LocalAgentConfig(system_instructions=sys_inst)
    output_chunks: List[str] = []
    async with Agent(config) as agent:
        response = await agent.chat(prompt)
        async for token in response:
            output_chunks.append(token)
    reply = "".join(output_chunks).strip()
    tool_call = _extract_tool_call_from_text(reply) if req.tools else None
    if tool_call:
        return {"role": "assistant", "content": None, "tool_calls": [tool_call]}
    return {"role": "assistant", "content": reply}


@app.post("/v1/chat/completions")
async def chat_completions(req: ChatRequest):
    if genai is not None and (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")):
        message = await _run_with_genai(req)
    elif Agent is not None:
        message = await _run_with_antigravity_sdk(req)
    else:
        message = {
            "role": "assistant",
            "content": "Install `google-genai` (with GEMINI_API_KEY) or `google-antigravity` to use this bridge.",
        }

    cid = f"chatcmpl-ag-{int(time.time())}"
    finish_reason = "tool_calls" if message.get("tool_calls") else "stop"

    if req.stream:
        async def event_stream():
            delta: Dict[str, Any] = {"role": "assistant"}
            if message.get("content"):
                delta["content"] = message["content"]
            if message.get("tool_calls"):
                delta["tool_calls"] = [
                    {"index": i, **tc} for i, tc in enumerate(message["tool_calls"])
                ]
            chunk = {
                "id": cid,
                "object": "chat.completion.chunk",
                "created": int(time.time()),
                "model": req.model,
                "choices": [{"index": 0, "delta": delta, "finish_reason": finish_reason}],
            }
            yield f"data: {json.dumps(chunk)}\n\n"
            yield "data: [DONE]\n\n"

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    return {
        "id": cid,
        "object": "chat.completion",
        "created": int(time.time()),
        "model": req.model,
        "choices": [
            {
                "index": 0,
                "message": message,
                "finish_reason": finish_reason,
            }
        ],
    }


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
