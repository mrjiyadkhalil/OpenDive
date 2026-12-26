"""
OpenDive -> Google Antigravity Local Bridge (OpenAI-compatible server)

Lets OpenDive connect to Google Antigravity via:
  Settings -> Connect your own server -> http://127.0.0.1:8765/v1

Requirements:
  pip install google-antigravity fastapi uvicorn
  set GEMINI_API_KEY=your_api_key_here
Run:
  python integrations/antigravity/antigravity-bridge.py
"""
import asyncio
import time
from typing import Any, Dict, List

from fastapi import FastAPI
from pydantic import BaseModel
import uvicorn
from google.antigravity import Agent, LocalAgentConfig

app = FastAPI(title="OpenDive Antigravity Bridge")


class ChatRequest(BaseModel):
    model: str = "antigravity-agent"
    messages: List[Dict[str, Any]]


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
            }
        ],
    }


@app.post("/v1/chat/completions")
async def chat_completions(req: ChatRequest):
    parts: List[str] = []
    for m in req.messages:
        role = m.get("role", "user")
        content = m.get("content", "")
        if isinstance(content, list):
            text_chunks = [c.get("text", "") for c in content if isinstance(c, dict) and c.get("type") == "text"]
            content = "\n".join(text_chunks)
        parts.append(f"[{role}]: {content}")
    prompt = "\n".join(parts)

    config = LocalAgentConfig(
        system_instructions="You are connected to OpenDive desktop agent. Reply concisely in the exact format requested."
    )
    output_chunks: List[str] = []
    async with Agent(config) as agent:
        response = await agent.chat(prompt)
        async for token in response:
            output_chunks.append(token)

    reply = "".join(output_chunks)
    return {
        "id": f"chatcmpl-ag-{int(time.time())}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": req.model,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": reply},
                "finish_reason": "stop",
            }
        ],
    }


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
