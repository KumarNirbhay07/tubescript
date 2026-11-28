import json
import os
import re
from typing import AsyncIterator, Dict, List, Optional, Sequence

import httpx

from models import (
    AiChatMessage,
    AiPresetType,
    AiProviderType,
    TranscriptSegment,
)
from services import format_timestamp_human

MAX_TRANSCRIPT_CHARS = 36_000

DEFAULT_MODELS: Dict[AiProviderType, str] = {
    "gemini": "gemini-2.5-flash",
    "groq": "llama-3.3-70b-versatile",
    "openai": "gpt-4o-mini",
}

ENV_KEY_NAMES: Dict[AiProviderType, str] = {
    "gemini": "GEMINI_API_KEY",
    "groq": "GROQ_API_KEY",
    "openai": "OPENAI_API_KEY",
}

PRESET_INSTRUCTIONS: Dict[AiPresetType, str] = {
    "cornell_notes": (
        "Create structured **Cornell Notes** from this lecture:\n"
        "1. **Cue Column (Questions & Prompts)** — 5-7 sharp review questions.\n"
        "2. **Detailed Notes** — hierarchical Markdown sections with inline `[MM:SS]` citations for every key point.\n"
        "3. **Bottom Summary** — a crisp 3-sentence synthesis."
    ),
    "exam_cheatsheet": (
        "Create a high-yield **Exam Revision Cheat Sheet** strictly from this transcript:\n"
        "- **Core Definitions & Principles** (with `[MM:SS]` citations)\n"
        "- **Important Formulas / Complexities / Numbers**\n"
        "- **Common Pitfalls & Edge Cases**\n"
        "- **5 Rapid-Recall Q&A Flashcards**"
    ),
    "code_formula_extract": (
        "Extract every **Algorithm, Code Pattern, Equation, Architecture, and Technical Parameter** mentioned in this video.\n"
        "- Format equations cleanly in Markdown/LaTeX.\n"
        "- Include exact `[MM:SS]` citations where each formula or technical step is explained."
    ),
    "eli5_summary": (
        "Create an **ELI5 (Explain Like I'm 5) Intuition Guide** strictly grounded in this transcript:\n"
        "- **Big Picture Intuition** (plain language)\n"
        "- **Key Analogies & Examples Used** (with `[MM:SS]` timestamps)\n"
        "- **Step-by-Step Breakdown** without unnecessary jargon."
    ),
    "action_items": (
        "Extract a **Concrete Action Items & Takeaways Playbook** from this video:\n"
        "- **Immediate Action Steps** (numbered checklist with `[MM:SS]` citations)\n"
        "- **Tools, Resources & Concepts Referenced**\n"
        "- **Key Decisions / Rules to Remember**"
    ),
}


class MissingAiApiKeyError(ValueError):
    """Raised when neither a request header API key nor a server env key is provided."""


def resolve_api_key(provider: AiProviderType, header_key: Optional[str]) -> str:
    """Resolve user-supplied BYOK header key or optional server env var. Never logs or stores keys."""
    cleaned_header = (header_key or "").strip()
    if cleaned_header:
        return cleaned_header
    env_var = ENV_KEY_NAMES[provider]
    env_key = (os.getenv(env_var) or "").strip()
    if env_key:
        return env_key
    raise MissingAiApiKeyError(
        f"No API key provided for {provider}. Open AI Settings (BYOK) and paste your {provider.upper()} key."
    )


def sanitize_error_message(raw_message: str, api_key: str) -> str:
    """Strip any occurrence of the user's API key or bearer/query secrets from error text."""
    sanitized = raw_message or "Upstream AI request failed."
    if api_key:
        sanitized = sanitized.replace(api_key, "[REDACTED]")
    sanitized = re.sub(r"([?&](?:key|api_key)=)[^&\s]+", r"\1[REDACTED]", sanitized, flags=re.IGNORECASE)
    sanitized = re.sub(r"(Bearer\s+)[A-Za-z0-9._-]+", r"\1[REDACTED]", sanitized, flags=re.IGNORECASE)
    return sanitized


def format_transcript_for_ai(
    segments: Sequence[TranscriptSegment],
    max_chars: int = MAX_TRANSCRIPT_CHARS,
) -> str:
    """
    Format transcript segments as `[MM:SS] text` lines, applying balanced sampling
    when long videos exceed `max_chars` so intro, middle, and conclusion stay represented.
    """
    lines = [
        f"[{format_timestamp_human(seg.start)}] {seg.text.strip()}"
        for seg in segments
        if seg.text.strip()
    ]
    full_text = "\n".join(lines)
    if len(full_text) <= max_chars:
        return full_text

    # Smart multi-window sampling across intro, evenly spaced middle slices, and conclusion
    n = len(lines)
    if n <= 10:
        return full_text[:max_chars]

    # Reserve ~25% for intro, ~20% for conclusion, ~55% for evenly spaced middle chunks
    intro_budget = int(max_chars * 0.25)
    outro_budget = int(max_chars * 0.20)
    middle_budget = max_chars - intro_budget - outro_budget

    chosen_indices: set[int] = set()
    acc = 0
    for idx in range(n):
        line_len = len(lines[idx]) + 1
        if acc + line_len > intro_budget:
            break
        chosen_indices.add(idx)
        acc += line_len

    acc = 0
    for idx in range(n - 1, -1, -1):
        if idx in chosen_indices:
            break
        line_len = len(lines[idx]) + 1
        if acc + line_len > outro_budget:
            break
        chosen_indices.add(idx)
        acc += line_len

    remaining_indices = [i for i in range(n) if i not in chosen_indices]
    if remaining_indices and middle_budget > 200:
        num_windows = 6
        window_budget = middle_budget // num_windows
        step = max(1, len(remaining_indices) // num_windows)
        for w in range(num_windows):
            start_pos = w * step
            w_acc = 0
            for pos in range(start_pos, len(remaining_indices)):
                idx = remaining_indices[pos]
                line_len = len(lines[idx]) + 1
                if w_acc + line_len > window_budget:
                    break
                chosen_indices.add(idx)
                w_acc += line_len

    sorted_indices = sorted(chosen_indices)
    sampled_lines: List[str] = []
    prev_idx: Optional[int] = None
    for idx in sorted_indices:
        if prev_idx is not None and idx > prev_idx + 1:
            sampled_lines.append("[... middle section condensed for token budget ...]")
        sampled_lines.append(lines[idx])
        prev_idx = idx

    return "\n".join(sampled_lines)[:max_chars]


def _build_error_friendly_message(
    provider: AiProviderType, status_code: int, raw_body: str, api_key: str
) -> str:
    label = provider.upper()
    if status_code in (401, 403):
        return f"Invalid or unauthorized {label} API key (HTTP {status_code}). Check your key in AI Settings."
    if status_code == 429:
        return f"{label} quota or rate limit exceeded (HTTP 429). Wait a moment or switch provider."
    cleaned_body = sanitize_error_message(raw_body, api_key)
    try:
        parsed = json.loads(cleaned_body)
        err_obj = parsed.get("error")
        if isinstance(err_obj, dict) and err_obj.get("message"):
            return f"{label} error ({status_code}): {sanitize_error_message(str(err_obj['message']), api_key)}"
    except Exception:
        pass
    return f"{label} error ({status_code}): {cleaned_body[:260]}"


def _sse_event(payload: Dict[str, object]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


async def _stream_gemini(
    api_key: str,
    model: str,
    system_prompt: str,
    messages: List[AiChatMessage],
) -> AsyncIterator[str]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    contents = [
        {
            "role": "model" if msg.role == "assistant" else "user",
            "parts": [{"text": msg.content}],
        }
        for msg in messages
    ]
    body = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.3},
    }

    async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=15.0)) as client:
        async with client.stream("POST", url, headers=headers, json=body) as resp:
            if resp.status_code >= 400:
                err_bytes = await resp.aread()
                msg = _build_error_friendly_message(
                    "gemini",
                    resp.status_code,
                    err_bytes.decode("utf-8", errors="replace"),
                    api_key,
                )
                yield _sse_event({"type": "error", "message": msg, "status": resp.status_code})
                return

            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    chunk = json.loads(data_str)
                    candidates = chunk.get("candidates") or []
                    if not candidates:
                        continue
                    parts = candidates[0].get("content", {}).get("parts") or []
                    text = "".join(str(p.get("text", "")) for p in parts)
                    if text:
                        yield _sse_event({"type": "token", "text": text})
                except Exception:
                    continue

    yield _sse_event({"type": "done"})


async def _stream_openai_compatible(
    provider: AiProviderType,
    api_key: str,
    model: str,
    system_prompt: str,
    messages: List[AiChatMessage],
) -> AsyncIterator[str]:
    endpoint = (
        "https://api.groq.com/openai/v1/chat/completions"
        if provider == "groq"
        else "https://api.openai.com/v1/chat/completions"
    )
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }
    body = {
        "model": model,
        "stream": True,
        "temperature": 0.3,
        "messages": [
            {"role": "system", "content": system_prompt},
            *[{"role": m.role, "content": m.content} for m in messages],
        ],
    }

    async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=15.0)) as client:
        async with client.stream("POST", endpoint, headers=headers, json=body) as resp:
            if resp.status_code >= 400:
                err_bytes = await resp.aread()
                msg = _build_error_friendly_message(
                    provider,
                    resp.status_code,
                    err_bytes.decode("utf-8", errors="replace"),
                    api_key,
                )
                yield _sse_event({"type": "error", "message": msg, "status": resp.status_code})
                return

            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    chunk = json.loads(data_str)
                    choices = chunk.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    text = str(delta.get("content") or "")
                    if text:
                        yield _sse_event({"type": "token", "text": text})
                except Exception:
                    continue

    yield _sse_event({"type": "done"})


async def stream_ai_generate(
    provider: AiProviderType,
    api_key: str,
    preset: AiPresetType,
    title: str,
    video_id: str,
    language: str,
    segments: Sequence[TranscriptSegment],
    model: Optional[str] = None,
) -> AsyncIterator[str]:
    """Stream preset-based study notes grounded strictly in the video transcript."""
    chosen_model = (model or "").strip() or DEFAULT_MODELS[provider]
    formatted_transcript = format_transcript_for_ai(segments)
    preset_prompt = PRESET_INSTRUCTIONS[preset]

    system_prompt = (
        "You are TubeScript AI Copilot. Generate clear, well-structured Markdown study output "
        "grounded STRICTLY in the provided YouTube video transcript. "
        "Always cite inline timestamps using exact [MM:SS] or [HH:MM:SS] format from the transcript. "
        "Do not invent facts not present in the transcript."
    )
    user_message = (
        f"Video Title: {title}\n"
        f"Video ID: {video_id}\n"
        f"Language: {language}\n\n"
        f"Task:\n{preset_prompt}\n\n"
        f"Transcript:\n{formatted_transcript}"
    )
    messages = [AiChatMessage(role="user", content=user_message)]

    try:
        if provider == "gemini":
            async for ev in _stream_gemini(api_key, chosen_model, system_prompt, messages):
                yield ev
        else:
            async for ev in _stream_openai_compatible(
                provider, api_key, chosen_model, system_prompt, messages
            ):
                yield ev
    except httpx.HTTPError as exc:
        yield _sse_event(
            {
                "type": "error",
                "message": sanitize_error_message(f"Network error contacting {provider}: {exc}", api_key),
                "status": 502,
            }
        )


async def stream_ai_chat(
    provider: AiProviderType,
    api_key: str,
    title: str,
    video_id: str,
    language: str,
    segments: Sequence[TranscriptSegment],
    messages: Sequence[AiChatMessage],
    model: Optional[str] = None,
) -> AsyncIterator[str]:
    """Stream multi-turn 'Ask This Video' Q&A strictly grounded in the transcript with [MM:SS] citations."""
    chosen_model = (model or "").strip() or DEFAULT_MODELS[provider]
    formatted_transcript = format_transcript_for_ai(segments)

    system_prompt = (
        f"You are TubeScript AI Copilot answering questions strictly about the video \"{title}\" ({video_id}, {language}).\n"
        "Rules:\n"
        "1. Answer ONLY using facts present in the timestamped transcript below. If the transcript does not cover something, state that clearly.\n"
        "2. Cite exact clickable timestamps like [04:12] or [12:05] for every key claim.\n"
        "3. Format your answer in crisp, readable Markdown.\n\n"
        f"--- TRANSCRIPT START ---\n{formatted_transcript}\n--- TRANSCRIPT END ---"
    )

    trimmed_messages = list(messages[-12:])

    try:
        if provider == "gemini":
            async for ev in _stream_gemini(api_key, chosen_model, system_prompt, trimmed_messages):
                yield ev
        else:
            async for ev in _stream_openai_compatible(
                provider, api_key, chosen_model, system_prompt, trimmed_messages
            ):
                yield ev
    except httpx.HTTPError as exc:
        yield _sse_event(
            {
                "type": "error",
                "message": sanitize_error_message(f"Network error contacting {provider}: {exc}", api_key),
                "status": 502,
            }
        )
