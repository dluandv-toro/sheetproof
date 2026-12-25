"""Unified LLM backend interface: OpenAI-compatible HTTP client and optional offline vLLM engine."""
from __future__ import annotations

import os
import threading
import time
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any, Protocol, runtime_checkable
from urllib.parse import urlparse

import requests

from .contracts import FAST_BUDGET

TRANSIENT_STATUS_CODES = frozenset({429, 500, 502, 503, 504})
_PARAM_FIELDS = frozenset(
    {"n", "temperature", "top_p", "top_k", "max_tokens", "seed", "presence_penalty", "stop"}
)


class LLMError(RuntimeError):
    """Base error raised by LLM engine backends."""


class LLMTimeoutError(LLMError, TimeoutError):
    """Raised when a per-call or total LLM request deadline expires."""


class LLMHTTPError(LLMError):
    """Raised when an OpenAI-compatible HTTP endpoint returns an error response."""

    def __init__(self, message: str, *, status_code: int | None = None, body: str = "") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.body = body


@dataclass
class ChatParams:
    """Sampling parameters compatible with both OpenAICompatEngine and pipeline callers."""

    n: int = 1
    temperature: float = 0.0
    top_p: float | None = None
    top_k: int | None = None
    max_tokens: int = 2048
    seed: int | None = None
    presence_penalty: float | None = None
    stop: list[str] | None = None
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass
class ChatChoice:
    """Normalized completion choice compatible with vLLM's `.outputs[i].text` attribute."""

    text: str
    content: str
    reasoning: str = ""
    finish_reason: str | None = None


@dataclass
class ChatOutput:
    """Normalized per-prompt output container compatible with vLLM's RequestOutput."""

    outputs: list[ChatChoice]
    usage: dict[str, Any] = field(default_factory=dict)


def split_thinking(
    content: Any,
    reasoning_content: str | None = None,
    finish_reason: str | None = None,
) -> tuple[str, str, str]:
    """Extract `(full_text, clean_content, reasoning)` from HTTP message fields or `<think>` tags."""
    raw_content = content if isinstance(content, str) else ("" if content is None else str(content))
    raw_reasoning = (reasoning_content or "").strip() if reasoning_content is not None else ""

    if raw_reasoning:
        if "<think>" in raw_content:
            if "</think>" in raw_content:
                head, tail = raw_content.rsplit("</think>", 1)
                inner = head.split("<think>", 1)[1].strip()
                clean_content = tail.strip()
            else:
                inner = raw_content.split("<think>", 1)[1].strip()
                clean_content = ""
            if inner and inner not in raw_reasoning:
                raw_reasoning = f"{raw_reasoning}\n{inner}".strip()
        elif "</think>" in raw_content:
            before, after = raw_content.rsplit("</think>", 1)
            if before.strip() and before.strip() not in raw_reasoning:
                raw_reasoning = f"{raw_reasoning}\n{before.strip()}".strip()
            clean_content = after.strip()
        else:
            clean_content = raw_content.strip()

        if clean_content == "" and finish_reason == "length":
            text = f"<think>\n{raw_reasoning}"
        elif clean_content:
            text = f"<think>\n{raw_reasoning}\n</think>\n{clean_content}"
        else:
            text = f"<think>\n{raw_reasoning}\n</think>"
        return text, clean_content, raw_reasoning

    if "<think>" in raw_content:
        if "</think>" in raw_content:
            head, tail = raw_content.rsplit("</think>", 1)
            reasoning = head.split("<think>", 1)[1].strip()
            clean_content = tail.strip()
            text = (
                f"<think>\n{reasoning}\n</think>\n{clean_content}"
                if clean_content
                else f"<think>\n{reasoning}\n</think>"
            )
            return text, clean_content, reasoning
        reasoning = raw_content.split("<think>", 1)[1].strip()
        return raw_content, "", reasoning

    if "</think>" in raw_content:
        before, after = raw_content.rsplit("</think>", 1)
        reasoning = before.strip()
        clean_content = after.strip()
        text = (
            f"<think>\n{reasoning}\n</think>\n{clean_content}"
            if clean_content
            else f"<think>\n{reasoning}\n</think>"
        )
        return text, clean_content, reasoning

    return raw_content, raw_content, ""


@runtime_checkable
class BaseEngine(Protocol):
    """Unified interface shared by OpenAICompatEngine and VLLMEngine."""

    supports_thinking: bool
    SamplingParams: Any

    def params(self, **kw: Any) -> Any: ...

    def chat(
        self,
        chats: list[list[dict[str, Any]]],
        params: Any,
        *,
        thinking: bool = False,
        lora: Any = False,
        prefill: bool = False,
    ) -> list[Any]: ...

    def n_tokens(self, chat: list[dict[str, Any]]) -> int: ...


class OpenAICompatEngine:
    """HTTP `/chat/completions` backend supporting OpenAI, Gemini compat, Ollama, vLLM server, SGLang."""

    def __init__(
        self,
        model: str | None = None,
        *,
        base_url: str | None = None,
        api_key: str | None = None,
        timeout_s: float = FAST_BUDGET.call_timeout_s,
        max_retries: int = 1,
        retry_backoff_s: float = 0.5,
        max_concurrency: int = 4,
        supports_thinking: bool = False,
        supports_n: bool = False,
        supports_seed: bool | None = None,
        supports_presence_penalty: bool | None = None,
        send_chat_template_kwargs: bool = False,
        include_top_k: bool = False,
        extra_headers: dict[str, str] | None = None,
        session: Any | None = None,
    ) -> None:
        resolved_model = model or os.environ.get("MODEL_NAME") or os.environ.get("OPENAI_MODEL")
        if not resolved_model or not str(resolved_model).strip():
            raise ValueError("model is required (pass model=... or set MODEL_NAME)")

        resolved_base = (
            base_url
            or os.environ.get("OPENAI_BASE_URL")
            or "https://api.openai.com/v1"
        ).rstrip("/")
        if resolved_base.endswith("/chat/completions"):
            self.endpoint = resolved_base
        else:
            self.endpoint = f"{resolved_base}/chat/completions"

        resolved_key = api_key if api_key is not None else os.environ.get("OPENAI_API_KEY", "")

        if timeout_s <= 0:
            raise ValueError(f"timeout_s must be > 0, got {timeout_s}")
        if max_retries < 0:
            raise ValueError(f"max_retries must be >= 0, got {max_retries}")
        if max_concurrency < 1:
            raise ValueError(f"max_concurrency must be >= 1, got {max_concurrency}")

        self.model = str(resolved_model).strip()
        self.base_url = resolved_base
        self.api_key = str(resolved_key)
        self.timeout_s = float(timeout_s)
        self.max_retries = int(max_retries)
        self.retry_backoff_s = float(retry_backoff_s)
        self.max_concurrency = int(max_concurrency)
        self.supports_thinking = bool(supports_thinking)
        self.supports_n = bool(supports_n)
        is_gemini_compat = (urlparse(resolved_base).hostname or "").lower() == "generativelanguage.googleapis.com"
        self.supports_seed = (not is_gemini_compat) if supports_seed is None else bool(supports_seed)
        self.supports_presence_penalty = (
            (not is_gemini_compat) if supports_presence_penalty is None else bool(supports_presence_penalty)
        )
        self.send_chat_template_kwargs = bool(send_chat_template_kwargs)
        self.include_top_k = bool(include_top_k)
        self.extra_headers = dict(extra_headers or {})
        self._session = session if session is not None else requests.Session()
        self._lock = threading.Lock()
        self.call_count = 0
        self.SamplingParams = ChatParams

    def params(self, **kw: Any) -> ChatParams:
        known: dict[str, Any] = {}
        extra: dict[str, Any] = {}
        for k, v in kw.items():
            if k in _PARAM_FIELDS:
                known[k] = v
            else:
                extra[k] = v
        if extra:
            known["extra"] = extra
        return ChatParams(**known)

    def n_tokens(self, chat: Sequence[dict[str, Any]]) -> int:
        return sum(max(1, len(str(m.get("content", ""))) // 3) + 6 for m in chat) + 8

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if self.extra_headers:
            headers.update(self.extra_headers)
        return headers

    def _build_payload(
        self,
        messages: list[dict[str, Any]],
        p: ChatParams,
        *,
        thinking: bool,
        n_req: int,
        seed_offset: int = 0,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": p.temperature,
            "max_tokens": p.max_tokens,
        }
        if n_req > 1:
            payload["n"] = n_req
        if p.top_p is not None:
            payload["top_p"] = p.top_p
        if self.include_top_k and p.top_k is not None:
            payload["top_k"] = p.top_k
        if self.supports_seed and p.seed is not None:
            payload["seed"] = p.seed + seed_offset
        if self.supports_presence_penalty and p.presence_penalty is not None:
            payload["presence_penalty"] = p.presence_penalty
        if p.stop is not None:
            payload["stop"] = p.stop
        if self.send_chat_template_kwargs:
            payload["chat_template_kwargs"] = {"enable_thinking": bool(thinking)}
        return payload

    def _parse_choices(self, data: dict[str, Any]) -> list[ChatChoice]:
        choices_raw = data.get("choices")
        if not isinstance(choices_raw, list) or not choices_raw:
            raise LLMError(f"Invalid /chat/completions response: missing non-empty 'choices' ({data!r})")
        parsed: list[ChatChoice] = []
        for ch in choices_raw:
            msg = ch.get("message") if isinstance(ch, dict) else None
            if not isinstance(msg, dict):
                msg = {}
            raw_content = msg.get("content")
            raw_reasoning = msg.get("reasoning_content")
            if raw_reasoning is None:
                raw_reasoning = msg.get("reasoning")
            finish_reason = ch.get("finish_reason") if isinstance(ch, dict) else None
            text, clean_content, reasoning = split_thinking(raw_content, raw_reasoning, finish_reason)
            parsed.append(
                ChatChoice(
                    text=text,
                    content=clean_content,
                    reasoning=reasoning,
                    finish_reason=finish_reason,
                )
            )
        return parsed

    def _request_once(
        self,
        payload: dict[str, Any],
        timeout_s: float,
        *,
        deadline: float | None = None,
    ) -> dict[str, Any]:
        headers = self._headers()
        last_err: Exception | None = None

        for attempt in range(self.max_retries + 1):
            req_timeout = timeout_s
            if deadline is not None:
                rem = deadline - time.monotonic()
                if rem <= 0:
                    raise LLMTimeoutError("Total LLM timeout exceeded before HTTP request")
                req_timeout = min(timeout_s, rem)

            with self._lock:
                self.call_count += 1

            try:
                resp = self._session.post(
                    self.endpoint,
                    json=payload,
                    headers=headers,
                    timeout=req_timeout,
                )
            except (requests.Timeout, TimeoutError) as exc:
                # Hard per-call timeout: fail fast instead of retrying and exceeding cap.
                raise LLMTimeoutError(f"LLM request timed out after {req_timeout:.2f}s") from exc
            except requests.ConnectionError as exc:
                last_err = exc
                if attempt < self.max_retries:
                    self._sleep_backoff(attempt, deadline)
                    continue
                raise LLMError(f"Connection error calling {self.endpoint}: {exc}") from exc
            except requests.RequestException as exc:
                raise LLMError(f"HTTP client error calling {self.endpoint}: {exc}") from exc

            status = int(resp.status_code)
            if status in TRANSIENT_STATUS_CODES and attempt < self.max_retries:
                self._sleep_backoff(attempt, deadline)
                continue
            if status >= 400:
                body = getattr(resp, "text", "") or ""
                raise LLMHTTPError(
                    f"HTTP {status} from {self.endpoint}: {body[:300]}",
                    status_code=status,
                    body=body,
                )

            try:
                data = resp.json()
            except ValueError as exc:
                raise LLMError(f"Non-JSON response from {self.endpoint}") from exc
            if not isinstance(data, dict) or not isinstance(data.get("choices"), list) or not data["choices"]:
                raise LLMError(f"Malformed /chat/completions payload: {data!r}")
            return data

        raise LLMError(f"Failed calling {self.endpoint}: {last_err}")

    def _sleep_backoff(self, attempt: int, deadline: float | None) -> None:
        delay = self.retry_backoff_s * (2**attempt)
        if deadline is not None:
            rem = deadline - time.monotonic()
            if rem <= 0:
                raise LLMTimeoutError("Total LLM timeout exceeded during retry backoff")
            delay = min(delay, rem)
        if delay > 0:
            time.sleep(delay)

    def _coerce_params_list(self, params: Any, count: int) -> list[ChatParams]:
        if params is None:
            return [ChatParams()] * count
        if isinstance(params, ChatParams):
            return [params] * count
        if isinstance(params, dict):
            return [self.params(**params)] * count
        if isinstance(params, Sequence) and not isinstance(params, (str, bytes)):
            if len(params) != count:
                raise ValueError(f"params length ({len(params)}) != chats length ({count})")
            out: list[ChatParams] = []
            for p in params:
                if isinstance(p, ChatParams):
                    out.append(p)
                elif isinstance(p, dict):
                    out.append(self.params(**p))
                else:
                    raise TypeError(f"Unsupported per-chat params type: {type(p)!r}")
            return out
        raise TypeError(f"Unsupported params type: {type(params)!r}")

    def chat(
        self,
        chats: list[list[dict[str, Any]]],
        params: Any = None,
        *,
        thinking: bool = False,
        lora: Any = False,
        prefill: bool = False,
        timeout_s: float | None = None,
        total_timeout_s: float | None = None,
    ) -> list[ChatOutput]:
        del lora, prefill  # Not applicable to standard OpenAI-compatible endpoints.
        if not chats:
            return []

        call_timeout = float(timeout_s if timeout_s is not None else self.timeout_s)
        if call_timeout <= 0:
            raise ValueError(f"timeout_s must be > 0, got {call_timeout}")
        deadline = (time.monotonic() + float(total_timeout_s)) if total_timeout_s is not None else None

        params_list = self._coerce_params_list(params, len(chats))

        # Each job: (chat_idx, n_req, seed_offset, messages, ChatParams)
        jobs: list[tuple[int, int, int, list[dict[str, Any]], ChatParams]] = []
        for idx, (messages, p) in enumerate(zip(chats, params_list)):
            n_target = max(1, int(p.n))
            if n_target == 1 or self.supports_n:
                jobs.append((idx, n_target, 0, messages, p))
            else:
                for sample_idx in range(n_target):
                    jobs.append((idx, 1, sample_idx, messages, p))

        def _run_job(job: tuple[int, int, int, list[dict[str, Any]], ChatParams]) -> tuple[int, dict[str, Any], list[ChatChoice]]:
            chat_idx, n_req, seed_offset, messages, p = job
            payload = self._build_payload(
                messages,
                p,
                thinking=thinking,
                n_req=n_req,
                seed_offset=seed_offset,
            )
            data = self._request_once(payload, call_timeout, deadline=deadline)
            choices = self._parse_choices(data)
            return chat_idx, data, choices

        results: list[tuple[int, dict[str, Any], list[ChatChoice]]]
        if len(jobs) == 1:
            results = [_run_job(jobs[0])]
        else:
            workers = min(self.max_concurrency, len(jobs))
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = [pool.submit(_run_job, job) for job in jobs]
                results = [fut.result() for fut in futures]

        grouped_choices: list[list[ChatChoice]] = [[] for _ in chats]
        grouped_usage: list[dict[str, Any]] = [{} for _ in chats]
        for chat_idx, data, choices in results:
            grouped_choices[chat_idx].extend(choices)
            if isinstance(data.get("usage"), dict) and not grouped_usage[chat_idx]:
                grouped_usage[chat_idx] = dict(data["usage"])

        # Fallback if a provider advertised supports_n=True but returned fewer than requested choices.
        for idx, (messages, p) in enumerate(zip(chats, params_list)):
            n_target = max(1, int(p.n))
            seed_offset = 1
            while len(grouped_choices[idx]) < n_target:
                need = n_target - len(grouped_choices[idx])
                payload = self._build_payload(
                    messages,
                    p,
                    thinking=thinking,
                    n_req=need,
                    seed_offset=seed_offset,
                )
                data = self._request_once(payload, call_timeout, deadline=deadline)
                grouped_choices[idx].extend(self._parse_choices(data))
                seed_offset += 1
            if len(grouped_choices[idx]) > n_target:
                grouped_choices[idx] = grouped_choices[idx][:n_target]

        return [
            ChatOutput(outputs=grouped_choices[i], usage=grouped_usage[i])
            for i in range(len(chats))
        ]


class VLLMEngine:
    """Optional offline in-process vLLM engine wrapper (lazy-imports vllm/torch)."""

    def __init__(
        self,
        model: str,
        *,
        tp: int = 1,
        gpu_mem: float = 0.9,
        context: int = 32768,
        seed: int = 0,
        quant: str | None = None,
        lora: str | None = None,
        enforce_eager: bool = False,
        engine_kwargs: dict[str, Any] | None = None,
    ) -> None:
        os.environ.setdefault("VLLM_WORKER_MULTIPROC_METHOD", "spawn")
        os.environ.setdefault("VLLM_USE_FLASHINFER_SAMPLER", "0")

        from vllm import LLM, SamplingParams  # type: ignore[reportMissingImports]
        from vllm.lora.request import LoRARequest  # type: ignore[reportMissingImports]

        self.SamplingParams = SamplingParams
        kwargs = dict(engine_kwargs or {})
        if enforce_eager and "enforce_eager" not in kwargs:
            kwargs["enforce_eager"] = True
        kwargs.setdefault("language_model_only", True)
        use_quant = quant if (quant and str(quant).lower() != "none") else None
        use_lora = lora if (lora and os.path.exists(str(lora))) else None

        self.llm = LLM(
            model=model,
            tensor_parallel_size=tp,
            gpu_memory_utilization=gpu_mem,
            max_model_len=context,
            enable_prefix_caching=True,
            disable_log_stats=False,
            seed=seed,
            trust_remote_code=True,
            **({"quantization": use_quant} if use_quant else {}),
            **({"enable_lora": True, "max_lora_rank": 64, "max_loras": 1} if use_lora else {}),
            **kwargs,
        )
        self.lora = LoRARequest("sql", 1, str(use_lora)) if use_lora else None
        self.tokenizer = self.llm.get_tokenizer()
        tmpl = str(getattr(self.tokenizer, "chat_template", ""))
        self.supports_thinking = "enable_thinking" in tmpl or "<think>" in tmpl

    def params(self, **kw: Any) -> Any:
        return self.SamplingParams(**kw)

    def chat(
        self,
        chats: list[list[dict[str, Any]]],
        params: Any,
        *,
        thinking: bool = False,
        lora: bool = False,
        prefill: bool = False,
    ) -> list[Any]:
        """Batched chat completion."""
        kw: dict[str, Any] = {"use_tqdm": False}
        if self.supports_thinking or thinking:
            kw["chat_template_kwargs"] = {"enable_thinking": bool(thinking)}
        if lora and self.lora:
            kw["lora_request"] = self.lora
        if prefill:
            kw.update(add_generation_prompt=False, continue_final_message=True)
        return self.llm.chat(chats, params, **kw)

    def n_tokens(self, chat: list[dict[str, Any]]) -> int:
        return len(
            self.tokenizer.apply_chat_template(
                chat,
                tokenize=True,
                add_generation_prompt=True,
                return_dict=False,
            )
        )


# Backward compatibility alias for existing CLI / pipeline / test callers.
Engine = VLLMEngine


def create_engine(backend: str | None = None, **kwargs: Any) -> OpenAICompatEngine | VLLMEngine:
    """Instantiate an LLM engine by backend name ('openai' default or 'vllm')."""
    resolved = (backend or os.environ.get("SHEETPROOF_LLM_BACKEND") or "openai").strip().lower()
    if resolved in ("openai", "openai_compat", "openai-compat", "http"):
        return OpenAICompatEngine(**kwargs)
    if resolved == "vllm":
        return VLLMEngine(**kwargs)
    raise ValueError(f"Unsupported LLM backend: {resolved!r}")
