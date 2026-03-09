"""
Claude CLI Agent REST API Backend
==================================
Wraps Claude CLI (claude) as a streaming REST API with PDF/Markdown export.

Install dependencies:
    pip install fastapi uvicorn python-multipart reportlab markdown

Run:
    uvicorn claude_agent_backend:app --host 0.0.0.0 --port 8000 --reload

Requires Claude CLI installed and authenticated:
    npm install -g @anthropic-ai/claude-code
    claude  # login once
"""

import asyncio
import json
import subprocess
import uuid
from datetime import datetime
from io import BytesIO
from typing import AsyncGenerator

import markdown as md_lib
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

app = FastAPI(title="Claude Agent API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Models ────────────────────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    prompt: str
    conversation_id: str | None = None
    system_prompt: str | None = None
    max_turns: int = 10


class ExportRequest(BaseModel):
    conversation_id: str
    messages: list[dict]
    format: str  # "pdf" or "markdown"
    title: str = "Claude Agent Conversation"


# ─── Streaming chat endpoint ──────────────────────────────────────────────────

async def stream_claude(prompt: str, system_prompt: str | None, max_turns: int) -> AsyncGenerator[str, None]:
    """Stream Claude CLI output as SSE events."""
    cmd = [
        "claude",
        "-p", prompt,
        "--output-format", "stream-json",
        "--max-turns", str(max_turns),
        "--no-interactive",
    ]
    if system_prompt:
        cmd += ["--system-prompt", system_prompt]

    try:
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )

        full_text = ""
        async for line in process.stdout:
            raw = line.decode("utf-8").strip()
            if not raw:
                continue
            try:
                event = json.loads(raw)
                etype = event.get("type", "")

                # Accumulate streamed text
                if etype == "content_block_delta":
                    delta = event.get("delta", {})
                    if delta.get("type") == "text_delta":
                        chunk = delta.get("text", "")
                        full_text += chunk
                        yield f"data: {json.dumps({'type': 'chunk', 'text': chunk})}\n\n"

                elif etype == "message_stop":
                    yield f"data: {json.dumps({'type': 'done', 'full_text': full_text})}\n\n"

                elif etype == "error":
                    yield f"data: {json.dumps({'type': 'error', 'message': event.get('error', 'Unknown error')})}\n\n"

            except json.JSONDecodeError:
                # Fallback: treat as plain text chunk
                full_text += raw
                yield f"data: {json.dumps({'type': 'chunk', 'text': raw})}\n\n"

        await process.wait()

        # If process errored
        if process.returncode != 0:
            stderr = await process.stderr.read()
            error_msg = stderr.decode("utf-8").strip()
            yield f"data: {json.dumps({'type': 'error', 'message': error_msg or 'Claude CLI failed'})}\n\n"

    except FileNotFoundError:
        yield f"data: {json.dumps({'type': 'error', 'message': 'Claude CLI not found. Install: npm install -g @anthropic-ai/claude-code'})}\n\n"
    except Exception as e:
        yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"


@app.post("/chat/stream")
async def chat_stream(request: ChatRequest):
    """Stream Claude agent response as Server-Sent Events."""
    return StreamingResponse(
        stream_claude(request.prompt, request.system_prompt, request.max_turns),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


# ─── Export endpoints ──────────────────────────────────────────────────────────

@app.post("/export/markdown")
async def export_markdown(request: ExportRequest):
    """Export conversation as a Markdown file."""
    lines = [f"# {request.title}\n", f"*Exported: {datetime.now().strftime('%Y-%m-%d %H:%M')}*\n\n---\n"]

    for msg in request.messages:
        role = msg.get("role", "unknown").upper()
        content = msg.get("content", "")
        if role == "USER":
            lines.append(f"\n### 🧑 You\n{content}\n")
        else:
            lines.append(f"\n### 🤖 Claude\n{content}\n")

    markdown_content = "\n".join(lines)
    return Response(
        content=markdown_content,
        media_type="text/markdown",
        headers={"Content-Disposition": f'attachment; filename="conversation_{request.conversation_id[:8]}.md"'},
    )


@app.post("/export/pdf")
async def export_pdf(request: ExportRequest):
    """Export conversation as a styled PDF file."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=0.75 * inch,
        leftMargin=0.75 * inch,
        topMargin=1 * inch,
        bottomMargin=0.75 * inch,
    )

    styles = getSampleStyleSheet()
    story = []

    # Title
    title_style = ParagraphStyle(
        "Title",
        parent=styles["Title"],
        fontSize=20,
        spaceAfter=6,
        textColor="#0f172a",
    )
    story.append(Paragraph(request.title, title_style))
    story.append(Paragraph(f"<font size='9' color='#64748b'>Exported {datetime.now().strftime('%B %d, %Y at %H:%M')}</font>", styles["Normal"]))
    story.append(Spacer(1, 0.3 * inch))

    user_style = ParagraphStyle("UserMsg", parent=styles["Normal"], fontSize=11, backColor="#f1f5f9", borderPadding=(6, 6, 6, 6), spaceAfter=4)
    ai_style = ParagraphStyle("AIMsg", parent=styles["Normal"], fontSize=11, backColor="#f0fdf4", borderPadding=(6, 6, 6, 6), spaceAfter=4)
    label_style = ParagraphStyle("Label", parent=styles["Normal"], fontSize=9, textColor="#64748b", spaceBefore=12, spaceAfter=2)

    for msg in request.messages:
        role = msg.get("role", "unknown")
        content = msg.get("content", "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

        if role == "user":
            story.append(Paragraph("You", label_style))
            story.append(Paragraph(content, user_style))
        else:
            story.append(Paragraph("Claude", label_style))
            story.append(Paragraph(content, ai_style))

    doc.build(story)
    buffer.seek(0)

    return Response(
        content=buffer.read(),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="conversation_{request.conversation_id[:8]}.pdf"'},
    )


# ─── Health check ─────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    """Check if Claude CLI is available."""
    try:
        result = subprocess.run(["claude", "--version"], capture_output=True, text=True, timeout=5)
        return {"status": "ok", "claude_version": result.stdout.strip()}
    except FileNotFoundError:
        return {"status": "warning", "message": "Claude CLI not installed"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
