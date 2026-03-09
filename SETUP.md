# Claude Agent UI — Setup Guide

## What this is
A full-stack wrapper that exposes Claude CLI as a REST API, with a sleek multi-conversation UI featuring real-time streaming, Markdown rendering, and PDF/Markdown export.

## Architecture

```
Browser (React UI)
      ↕  SSE streaming / REST
FastAPI Backend (claude_agent_backend.py)
      ↕  subprocess
Claude CLI  ←→  Your MCP servers
```

---

## 1. Backend Setup

### Install dependencies
```bash
pip install fastapi uvicorn python-multipart reportlab markdown
```

### Ensure Claude CLI is installed & authenticated
```bash
npm install -g @anthropic-ai/claude-code
claude   # run once to authenticate
claude --version  # verify
```

### Start the backend
```bash
uvicorn claude_agent_backend:app --host 0.0.0.0 --port 8000 --reload
```

Test it: http://localhost:8000/health

---

## 2. Frontend Setup

### Option A — Drop into a React app (Vite/CRA)
```bash
npm create vite@latest claude-ui -- --template react
cd claude-ui
# Copy ClaudeAgentUI.jsx to src/App.jsx
npm run dev
```

### Option B — Use directly in claude.ai as an Artifact
- Open the ClaudeAgentUI.jsx artifact in Claude
- Change `const API_BASE = "http://localhost:8000"` to your actual backend URL if needed

---

## 3. Features

| Feature | Description |
|---|---|
| 🔄 Streaming | Real-time token-by-token streaming via SSE |
| 💬 Multi-conversation | Create, switch, delete conversations in the sidebar |
| 📝 Markdown rendering | Code blocks, headers, lists rendered beautifully |
| 📄 Export to PDF | Full conversation exported as styled PDF |
| 📋 Export to Markdown | Full conversation as `.md` file |
| ⚙️ System Prompt | Configurable system prompt per session |
| ⏹ Stop generation | Cancel streaming mid-response |

---

## 4. API Endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/chat/stream` | Stream Claude response (SSE) |
| POST | `/export/pdf` | Export conversation as PDF |
| POST | `/export/markdown` | Export conversation as Markdown |
| GET | `/health` | Health check + Claude version |

---

## 5. Customization

### Connect your MCPs
Claude CLI automatically uses MCPs configured in `~/.claude.json`. They'll work transparently through the backend.

### Change Claude model or flags
Edit the `cmd` list in `stream_claude()` in `claude_agent_backend.py`:
```python
cmd = [
    "claude",
    "-p", prompt,
    "--output-format", "stream-json",
    "--max-turns", str(max_turns),
    "--allowedTools", "Bash,Read,Write",   # restrict tool access
    "--no-interactive",
]
```

### Add auth to the backend
For production, add an API key check:
```python
from fastapi import Header, HTTPException

async def verify_key(x_api_key: str = Header(...)):
    if x_api_key != "your-secret-key":
        raise HTTPException(401)
```
