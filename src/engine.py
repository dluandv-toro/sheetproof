"""Interactive SheetProof proof engine: Anytime Wave Voting, Guard 1 caps, and SQL Playground."""
from __future__ import annotations

import hashlib
import inspect
import re
import threading
import time
import uuid
from collections import defaultdict
from collections.abc import Iterator, Sequence
from datetime import date
from pathlib import Path
from typing import Any

from . import context, fewshot, hints, ingest, prompts, sqlexec, values, views, voting
from .contracts import (
    InferenceBudget,
    ProofResponse,
    SqlExecutionProof,
    TrapWarning,
    _json_safe,
    get_budget,
)
from .llm import LLMError, LLMTimeoutError, OpenAICompatEngine
from .workspace import Workspace

_THINK_RE = re.compile(r"<think>(.*?)</think>", re.DOTALL)


def _extract_thinking(text: str, choice_reasoning: str = "") -> str | None:
    if choice_reasoning and choice_reasoning.strip():
        return choice_reasoning.strip()
    if not text:
        return None
    m = _THINK_RE.search(text)
    if m and m.group(1).strip():
        return m.group(1).strip()
    if "</think>" in text:
        before = text.rsplit("</think>", 1)[0].replace("<think>", "").strip()
        if before:
            return before
    return None


def _supports_timeout_kwargs(engine: Any) -> bool:
    if isinstance(engine, OpenAICompatEngine):
        return True
    try:
        sig = inspect.signature(engine.chat)
    except (TypeError, ValueError):
        return False
    params = sig.parameters
    return (
        "timeout_s" in params
        and "total_timeout_s" in params
        or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())
    )


def _call_engine(
    engine: Any,
    chats: list[list[dict[str, Any]]],
    params: Any,
    *,
    thinking: bool,
    call_timeout_s: float,
    remaining_s: float,
) -> list[Any]:
    if remaining_s <= 0:
        raise LLMTimeoutError("Total inference timeout exceeded")
    if _supports_timeout_kwargs(engine):
        return engine.chat(
            chats,
            params,
            thinking=thinking,
            timeout_s=min(float(call_timeout_s), float(remaining_s)),
            total_timeout_s=float(remaining_s),
        )
    return engine.chat(chats, params, thinking=thinking)


def _format_missing_filters_hint(missing: list[dict[str, Any]]) -> str:
    if not missing:
        return ""
    parts = []
    for item in missing:
        val = item.get("value")
        sug = item.get("suggestion")
        if sug:
            parts.append(f"'{val}' (did you mean '{sug}'?)")
        else:
            parts.append(f"'{val}' (not found in DB)")
    return "Missing filter value(s): " + "; ".join(parts) + ".\n"


def _normalize_choice(choice: Any) -> tuple[str, str]:
    text = str(getattr(choice, "text", "") or "")
    reasoning = str(getattr(choice, "reasoning", "") or "")
    return text, reasoning


def _preview_answer(pred: dict[str, Any] | None) -> Any:
    if not isinstance(pred, dict):
        return None
    ans = pred.get("answer")
    if isinstance(ans, dict) and "columns" in ans and "rows" in ans:
        cols = [str(c) for c in (ans.get("columns") or [])]
        rows = ans.get("rows") or []
        return {"columns": cols[:6], "row_count": len(rows)}
    if isinstance(ans, list):
        return _json_safe(ans[:5])
    return _json_safe(ans)


def _preview_sql(sql: str, limit: int = 240) -> str:
    clean = " ".join(str(sql or "").split()).strip()
    if len(clean) <= limit:
        return clean
    return clean[: max(0, limit - 1)].rstrip() + "…"


def _build_vote_groups(samples: list[dict[str, Any]]) -> tuple[dict[str, list[dict[str, Any]]], list[tuple[str, list[dict[str, Any]]]], list[dict[str, Any]]]:
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for s in samples:
        if s["pred"] is not None:
            grouped[voting.answer_key(s["pred"])].append(s)
    sorted_groups = sorted(grouped.items(), key=lambda kv: (-len(kv[1]), kv[0]))
    vote_groups = [
        {
            "key": key,
            "type": grp[0]["pred"]["type"],
            "answer": _json_safe(grp[0]["pred"].get("answer")),
            "count": len(grp),
            "sample_indices": [s["index"] for s in grp],
        }
        for key, grp in sorted_groups
    ]
    return grouped, sorted_groups, vote_groups


class ProofEngine:
    """Interactive Text-to-SQL engine returning verified ProofResponse payloads."""

    def __init__(
        self,
        engine: Any,
        *,
        fewshot_path: str | Path | None = None,
        threshold: float = 0.50,
        answer_unanswerable: bool = True,
        sql_timeout_s: float = 20.0,
        preview_rows_limit: int = 50,
    ) -> None:
        self.engine = engine
        self.threshold = float(threshold)
        self.answer_unanswerable = bool(answer_unanswerable)
        self.sql_timeout_s = float(sql_timeout_s)
        self.preview_rows_limit = max(1, int(preview_rows_limit))
        self.bank: fewshot.Bank | None = None
        if fewshot_path is not None and Path(fewshot_path).is_file():
            self.bank = fewshot.Bank(fewshot_path)
        self._known_cache: dict[str, dict[str, str]] = {}
        self._rule_rows_cache: dict[str, list[tuple[str, str]]] = {}

    def _get_known(self, workspace: Workspace) -> dict[str, str]:
        ws_id = workspace.workspace_id
        if ws_id not in self._known_cache:
            self._known_cache[ws_id] = values.known_values(workspace.db)
        return self._known_cache[ws_id]

    def _get_rule_rows(self, rulebook: str) -> list[tuple[str, str]]:
        if not rulebook:
            return []
        digest = hashlib.sha256(rulebook.encode("utf-8")).hexdigest()
        if digest not in self._rule_rows_cache:
            self._rule_rows_cache[digest] = hints.rule_rows(rulebook)
        return self._rule_rows_cache[digest]

    def _build_contexts(self, workspace: Workspace, question: str, as_of_date: str):
        meta = workspace.meta
        semantic = meta.get("semantic_layer") or {}
        has_views = bool(semantic.get("has_views") and semantic.get("view_sql"))
        has_debts = bool(semantic.get("has_debts"))

        if has_views:
            try:
                shown_meta, raw_note = views.hide_raw(workspace.db, meta, semantic["view_sql"])
            except Exception:
                shown_meta, raw_note = meta, ""
            view_desc = str(semantic.get("view_description") or "")
        else:
            shown_meta, raw_note, view_desc = meta, "", ""

        debt_desc = str(semantic.get("debt_description") or "") if has_debts else ""
        rulebook_block = f"\n\nRULEBOOK:\n{workspace.rulebook}" if workspace.rulebook else ""

        sys_main = prompts.SYSTEM + rulebook_block
        sys_alt = prompts.SYSTEM_ALT + rulebook_block

        biz_ctx_main = (
            "README:\n"
            + meta.get("readme", "")
            + "\n\nSCHEMA:\n"
            + ingest.schema_text(shown_meta)
            + raw_note
            + ("\n\nCANONICAL VIEWS:\n" + view_desc if view_desc else "")
            + ("\n\n" + debt_desc if debt_desc else "")
        )
        biz_ctx_alt = (
            "README:\n"
            + meta.get("readme", "")
            + "\n\nSCHEMA:\n"
            + ingest.schema_text(meta)
            + ("\n\n" + debt_desc if debt_desc else "")
        )

        periods = list(hints.question_hints(question, as_of_date, workspace.db, meta))
        hits = ingest.entity_hits(workspace.db, meta, question)
        applied_rules = hints.rule_lines(question, self._get_rule_rows(workspace.rulebook))
        out_of_range = hints.outside(periods, hints.data_span(meta))

        prompt_periods = periods + [f"RULEBOOK: {r}" for r in applied_rules]
        q_dict = {
            "question": question,
            "as_of_date": as_of_date,
            "_hits": hits,
            "_periods": prompt_periods,
        }

        shots = ""
        if self.bank is not None and has_views:
            rows = self.bank.retrieve(question, workspace.workspace_id, k=4, debt=has_debts)
            shots = fewshot.block(rows)

        return sys_main, biz_ctx_main, sys_alt, biz_ctx_alt, q_dict, applied_rules, out_of_range, shots, has_views

    def _ask_events(
        self,
        workspace: Workspace,
        question: str,
        as_of_date: str | None = None,
        *,
        mode: str = "fast",
        question_id: str | None = None,
        budget: InferenceBudget | None = None,
        history: Sequence[dict[str, Any]] | None = None,
        cancel_event: threading.Event | None = None,
        raise_on_error: bool = False,
    ) -> Iterator[tuple[str, dict[str, Any], ProofResponse | None]]:
        def _cancelled() -> bool:
            return cancel_event is not None and cancel_event.is_set()

        t0 = time.perf_counter()
        cfg = budget if budget is not None else get_budget(mode)
        deadline = time.monotonic() + cfg.total_timeout_s
        qid = question_id or f"q_{uuid.uuid4().hex[:8]}"
        resolved_date = as_of_date or hints.data_span(workspace.meta)[1] or date.today().isoformat()
        known = self._get_known(workspace)

        llm_calls_used = 0
        resolved_question: str | None = None
        if _cancelled():
            return

        if history and context.looks_followup(question):
            rem_calls = cfg.max_llm_calls - llm_calls_used
            rem_time = deadline - time.monotonic()
            if rem_calls > 0 and rem_time > 0:
                rewritten, used_rewrite = context.rewrite_question(
                    self.engine,
                    question,
                    history,
                    as_of_date=resolved_date,
                    call_timeout_s=min(15.0, cfg.call_timeout_s),
                    remaining_s=rem_time,
                )
                if used_rewrite:
                    llm_calls_used += 1
                if rewritten.strip() and not context.same_question_text(rewritten, question):
                    resolved_question = rewritten.strip()
                yield (
                    "rewrite",
                    {
                        "original_question": question,
                        "resolved_question": resolved_question,
                        "rewritten": resolved_question is not None,
                        "llm_calls_used": llm_calls_used,
                    },
                    None,
                )

        if _cancelled():
            return

        effective_question = resolved_question or question

        (
            sys_main,
            biz_ctx_main,
            sys_alt,
            biz_ctx_alt,
            q_dict,
            applied_rules,
            out_of_range,
            shots,
            has_views,
        ) = self._build_contexts(workspace, effective_question, resolved_date)

        if out_of_range:
            resp = ProofResponse(
                question_id=qid,
                question=question,
                as_of_date=resolved_date,
                answer=None,
                confidence=1.0,
                status="unanswerable",
                applied_rules=applied_rules,
                trap_warnings=list(workspace.traps),
                elapsed_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                llm_calls_used=llm_calls_used,
                mode=cfg.mode,
                resolved_question=resolved_question,
                abstain_reason=None,
                total_samples=0,
            )
            yield ("final", resp.to_dict(), resp)
            return

        chat_main = prompts.chat(sys_main, biz_ctx_main, q_dict, shots=shots)
        chat_alt = prompts.chat(sys_alt, biz_ctx_alt, q_dict, shots="")

        samples: list[dict[str, Any]] = []
        timed_out = False

        def _execute_sample(sample_idx: int, text: str, reasoning: str) -> tuple[dict[str, Any] | None, SqlExecutionProof, str | None, list[dict[str, Any]]]:
            tr: dict[str, Any] = {}
            rem = max(0.5, deadline - time.monotonic())
            sql_timeout = min(self.sql_timeout_s, rem)
            try:
                pred = sqlexec.execute(workspace.db, text, effective_question, trace=tr, timeout=sql_timeout)
                sql_ran = str(tr.get("sql") or "")
                mf = values.missing_filters(sql_ran, known) if sql_ran else []
                rows_all = list(tr.get("rows") or [])
                lineage = tr.get("lineage") or (sqlexec.extract_sql_lineage(sql_ran) if sql_ran else None)
                proof = SqlExecutionProof(
                    sql=sql_ran,
                    columns=list(tr.get("columns") or []),
                    rows=rows_all[: self.preview_rows_limit],
                    total_rows_returned=int(tr.get("total_rows_returned", len(rows_all))),
                    elapsed_ms=float(tr.get("elapsed_ms", 0.0)),
                    error=None,
                    missing_filter_values=mf,
                    sample_index=sample_idx,
                    lineage=lineage,
                )
                return pred, proof, None, mf
            except Exception as exc:
                err_msg = str(exc)[:400]
                sql_ran = str(tr.get("sql") or "")
                mf = values.missing_filters(sql_ran, known) if sql_ran else []
                lineage = tr.get("lineage") or (sqlexec.extract_sql_lineage(sql_ran) if sql_ran else None)
                proof = SqlExecutionProof(
                    sql=sql_ran,
                    columns=[],
                    rows=[],
                    total_rows_returned=0,
                    elapsed_ms=float(tr.get("elapsed_ms", 0.0)),
                    error=err_msg,
                    missing_filter_values=mf,
                    sample_index=sample_idx,
                    lineage=lineage,
                )
                return None, proof, err_msg, mf

        def _sample_event(wave: int, idx: int, *, repaired: bool) -> dict[str, Any]:
            s = samples[idx]
            proof: SqlExecutionProof | None = s["proof"]
            pred: dict[str, Any] | None = s["pred"]
            return {
                "wave": wave,
                "sample_index": idx,
                "repaired": repaired,
                "ok": pred is not None,
                "elapsed_ms": float(proof.elapsed_ms if proof is not None else 0.0),
                "error": s["error"],
                "answer_type": pred.get("type") if isinstance(pred, dict) else None,
                "answer_preview": _preview_answer(pred),
                "sql_preview": _preview_sql(proof.sql if proof is not None else ""),
            }

        def _vote_event(wave: int, *, early_stop_flag: bool) -> dict[str, Any]:
            preds_now = [s["pred"] for s in samples]
            _, _, vg = _build_vote_groups(samples)
            if preds_now:
                lead, lead_conf = voting.vote(preds_now, len(preds_now), effective_question)
            else:
                lead, lead_conf = {"type": "abstain"}, 0.0
            return {
                "wave": wave,
                "early_stop": early_stop_flag,
                "total_samples": len(samples),
                "valid_samples": sum(1 for p in preds_now if p is not None),
                "confidence": round(float(lead_conf), 4),
                "leading_type": lead.get("type"),
                "leading_answer": _preview_answer(lead),
                "vote_groups": vg,
            }

        def _append_sample(prompt_chat: list[dict[str, Any]], text: str, raw_reasoning: str) -> int:
            idx = len(samples)
            pred, proof, err, mf = _execute_sample(idx, text, raw_reasoning)
            samples.append(
                {
                    "index": idx,
                    "prompt_chat": prompt_chat,
                    "text": text,
                    "reasoning": _extract_thinking(text, raw_reasoning),
                    "pred": pred,
                    "proof": proof,
                    "error": err,
                    "missing_filters": mf,
                }
            )
            return idx

        def _repair_indices(wave: int, indices: list[int]) -> Iterator[dict[str, Any]]:
            nonlocal llm_calls_used, timed_out
            for _ in range(cfg.max_repairs):
                if _cancelled():
                    return
                rem_calls = cfg.max_llm_calls - llm_calls_used
                rem_time = deadline - time.monotonic()
                if rem_calls <= 0 or rem_time <= 0:
                    if rem_time <= 0:
                        timed_out = True
                    break
                fail = [idx for idx in indices if samples[idx]["pred"] is None]
                if not fail:
                    break
                batch = fail[:rem_calls]
                rch = []
                for idx in batch:
                    s = samples[idx]
                    err = s["error"] or "Execution failed"
                    hint_txt = prompts.repair_hint(err) + _format_missing_filters_hint(s["missing_filters"])
                    prev_text = s["text"].split("</think>")[-1].strip() if "</think>" in s["text"] else s["text"]
                    rch.append(
                        s["prompt_chat"]
                        + [
                            {"role": "assistant", "content": prev_text or "(no answer)"},
                            {
                                "role": "user",
                                "content": f"ERROR: {err}\n{hint_txt}Fix the query. Answer again in the same format.",
                            },
                        ]
                    )
                llm_calls_used += len(batch)
                try:
                    routs = _call_engine(
                        self.engine,
                        rch,
                        self.engine.params(n=1, temperature=0.0, max_tokens=2048),
                        thinking=False,
                        call_timeout_s=cfg.call_timeout_s,
                        remaining_s=rem_time,
                    )
                except LLMTimeoutError:
                    timed_out = True
                    break
                for idx, out in zip(batch, routs):
                    if _cancelled():
                        return
                    if not out.outputs:
                        continue
                    rtext, rreason = _normalize_choice(out.outputs[0])
                    pred, proof, err, mf = _execute_sample(idx, rtext, rreason)
                    samples[idx]["text"] = samples[idx]["text"] + "\n#REPAIR\n" + rtext
                    if _extract_thinking(rtext, rreason):
                        samples[idx]["reasoning"] = _extract_thinking(rtext, rreason)
                    samples[idx]["pred"] = pred
                    samples[idx]["proof"] = proof
                    samples[idx]["error"] = err
                    samples[idx]["missing_filters"] = mf
                    yield _sample_event(wave, idx, repaired=True)

        try:
            # --- Wave 1 ---
            w1_indices: list[int] = []
            n_w1 = min(cfg.wave1_samples, cfg.max_llm_calls - llm_calls_used)
            if n_w1 > 0 and not _cancelled():
                yield (
                    "wave_start",
                    {
                        "wave": 1,
                        "target_samples": n_w1,
                        "thinking": False,
                        "llm_calls_used": llm_calls_used,
                    },
                    None,
                )
                n_main = (n_w1 + 1) // 2 if has_views else n_w1
                n_alt = (n_w1 - n_main) if has_views else 0
                wave1_specs: list[tuple[list[dict[str, Any]], int]] = [(chat_main, n_main)]
                if n_alt > 0:
                    wave1_specs.append((chat_alt, n_alt))

                for prompt_chat, n_req in wave1_specs:
                    if _cancelled():
                        return
                    rem_calls = cfg.max_llm_calls - llm_calls_used
                    rem_time = deadline - time.monotonic()
                    if rem_calls <= 0 or rem_time <= 0:
                        if rem_time <= 0:
                            timed_out = True
                        break
                    n_use = min(n_req, rem_calls)
                    llm_calls_used += n_use
                    try:
                        outs = _call_engine(
                            self.engine,
                            [prompt_chat],
                            self.engine.params(n=n_use, temperature=0.2 if n_use > 1 else 0.0, top_p=0.95, max_tokens=2048, seed=0),
                            thinking=False,
                            call_timeout_s=cfg.call_timeout_s,
                            remaining_s=rem_time,
                        )
                    except LLMTimeoutError:
                        timed_out = True
                        break
                    if outs and outs[0].outputs:
                        for ch in outs[0].outputs[:n_use]:
                            if _cancelled():
                                return
                            text, raw_reason = _normalize_choice(ch)
                            idx = _append_sample(prompt_chat, text, raw_reason)
                            w1_indices.append(idx)
                            yield ("sample_done", _sample_event(1, idx, repaired=False), None)

            if _cancelled():
                return

            if w1_indices:
                for ev in _repair_indices(1, w1_indices):
                    yield ("sample_done", ev, None)

            if _cancelled():
                return

            # --- Anytime Early-Stop check (fast mode) ---
            early_stop = False
            if cfg.mode == "fast" and len(samples) >= cfg.wave1_samples and all(s["pred"] is not None for s in samples):
                w1_preds = [s["pred"] for s in samples]
                w1_ans, w1_conf = voting.vote(w1_preds, len(w1_preds), effective_question)
                if w1_conf >= 1.0 - 1e-9 and w1_ans.get("type") != "abstain":
                    w1_anomalies = (
                        sqlexec.answer_warnings(w1_ans["type"], w1_ans.get("answer"))
                        if w1_ans["type"] != "unanswerable"
                        else []
                    )
                    w1_key = voting.answer_key(w1_ans)
                    w1_has_mf = any(
                        s["missing_filters"]
                        for s in samples
                        if s["pred"] is not None and voting.answer_key(s["pred"]) == w1_key
                    )
                    if not w1_anomalies and not w1_has_mf:
                        early_stop = True

            if w1_indices or timed_out:
                yield ("vote_update", _vote_event(1, early_stop_flag=early_stop), None)

            if _cancelled():
                return

            # --- Wave 2 escalation ---
            w2_indices: list[int] = []
            if not early_stop and cfg.wave2_samples > 0:
                rem_calls = cfg.max_llm_calls - llm_calls_used
                rem_time = deadline - time.monotonic()
                if rem_calls > 0 and rem_time > 0:
                    n_w2 = min(cfg.wave2_samples, rem_calls)
                    yield (
                        "wave_start",
                        {
                            "wave": 2,
                            "target_samples": n_w2,
                            "thinking": True,
                            "llm_calls_used": llm_calls_used,
                        },
                        None,
                    )
                    llm_calls_used += n_w2
                    try:
                        outs2 = _call_engine(
                            self.engine,
                            [chat_main],
                            self.engine.params(n=n_w2, temperature=0.6, top_p=0.95, max_tokens=4096, seed=1),
                            thinking=True,
                            call_timeout_s=cfg.call_timeout_s,
                            remaining_s=rem_time,
                        )
                        if outs2 and outs2[0].outputs:
                            for ch in outs2[0].outputs[:n_w2]:
                                if _cancelled():
                                    return
                                text, raw_reason = _normalize_choice(ch)
                                idx = _append_sample(chat_main, text, raw_reason)
                                w2_indices.append(idx)
                                yield ("sample_done", _sample_event(2, idx, repaired=False), None)
                    except LLMTimeoutError:
                        timed_out = True
                elif rem_time <= 0:
                    timed_out = True

            if _cancelled():
                return

            if w2_indices:
                for ev in _repair_indices(2, w2_indices):
                    yield ("sample_done", ev, None)
                yield ("vote_update", _vote_event(2, early_stop_flag=False), None)

            if _cancelled():
                return
        except LLMTimeoutError as exc:
            if raise_on_error:
                raise
            yield (
                "error",
                {"code": "llm_timeout", "detail": str(exc), "status_code": 504},
                None,
            )
            return
        except LLMError as exc:
            if raise_on_error:
                raise
            yield (
                "error",
                {"code": "llm_error", "detail": str(exc), "status_code": 502},
                None,
            )
            return
        except Exception as exc:
            if raise_on_error:
                raise
            yield (
                "error",
                {"code": "internal_error", "detail": str(exc), "status_code": 500},
                None,
            )
            return

        # --- Consensus voting & ProofResponse assembly ---
        preds = [s["pred"] for s in samples]
        grouped, sorted_groups, vote_groups = _build_vote_groups(samples)

        if preds:
            ans, conf = voting.vote(preds, len(preds), effective_question)
            eff_th = voting.effective_threshold(ans, preds, self.threshold)
            final = voting.final_answer(
                ans,
                conf,
                eff_th,
                out_of_range=False,
                answer_unanswerable=self.answer_unanswerable,
            )
        else:
            ans, conf, final = {"type": "abstain"}, 0.0, {"type": "abstain"}

        def _pick_rep(grp: list[dict[str, Any]]) -> dict[str, Any]:
            return min(
                grp,
                key=lambda s: (len(s["missing_filters"]) > 0, float(s["proof"].elapsed_ms if s["proof"] else 0.0), s["index"]),
            )

        winning_proof: SqlExecutionProof | None = None
        alternative_proofs: list[SqlExecutionProof] = []
        thinking: str | None = None
        trap_warnings: list[TrapWarning] = list(workspace.traps)
        abstain_reason: str | None = None
        total_samples = len(samples)

        if timed_out and not grouped:
            status = "error"
            answer = None
            conf = 0.0
        elif final["type"] == "unanswerable":
            status = "unanswerable"
            answer = None
            win_key = voting.answer_key(final)
            if win_key in grouped:
                rep = _pick_rep(grouped[win_key])
                winning_proof = rep["proof"]
                thinking = rep["reasoning"] or next((s["reasoning"] for s in grouped[win_key] if s["reasoning"]), None)
        elif final["type"] == "abstain":
            status = "abstain"
            answer = None
            if len(grouped) >= 2:
                abstain_reason = "conflicting"
            elif len(grouped) == 1:
                if voting._is_zero_or_empty(ans) and conf >= eff_th:
                    abstain_reason = "empty_result"
                elif timed_out:
                    abstain_reason = "timeout"
                else:
                    abstain_reason = "insufficient_samples"
            else:
                abstain_reason = "timeout" if timed_out else "insufficient_samples"
            if sorted_groups:
                for _, grp in sorted_groups:
                    rep = _pick_rep(grp)
                    if rep["proof"] is not None:
                        alternative_proofs.append(rep["proof"])
                    if thinking is None and rep["reasoning"]:
                        thinking = rep["reasoning"]
            else:
                for s in samples:
                    if s["proof"] is not None and s["proof"].sql:
                        alternative_proofs.append(s["proof"])
        else:
            status = "answered"
            answer = final.get("answer")
            win_key = voting.answer_key(final)
            if win_key in grouped:
                rep = _pick_rep(grouped[win_key])
                winning_proof = rep["proof"]
                thinking = rep["reasoning"] or next((s["reasoning"] for s in grouped[win_key] if s["reasoning"]), None)
            for key, grp in sorted_groups:
                if key == win_key:
                    continue
                alt_rep = _pick_rep(grp)
                if alt_rep["proof"] is not None:
                    alternative_proofs.append(alt_rep["proof"])

        if winning_proof is not None and winning_proof.missing_filter_values:
            trap_warnings.append(
                TrapWarning(
                    code="MISSING_FILTER_VALUES",
                    severity="warning",
                    scope="query",
                    title="Bộ lọc chứa giá trị không tồn tại trong dữ liệu",
                    detail="Một số giá trị so sánh '=' trong SQL không khớp bất kỳ dòng nào của workspace.",
                    sample_rows=winning_proof.missing_filter_values,
                )
            )
        if status == "answered":
            trap_warnings.extend(sqlexec.answer_warnings(final["type"], final.get("answer")))
        if timed_out:
            trap_warnings.append(
                TrapWarning(
                    code="LLM_TIMEOUT",
                    severity="warning",
                    scope="query",
                    title="Một phần lượt gọi LLM vượt giới hạn thời gian",
                    detail=f"Đã chạm trần thời gian ở chế độ {cfg.mode} (call_timeout_s={cfg.call_timeout_s}, total_timeout_s={cfg.total_timeout_s}).",
                )
            )

        resp = ProofResponse(
            question_id=qid,
            question=question,
            as_of_date=resolved_date,
            answer=answer,
            confidence=round(float(conf), 4),
            status=status,
            vote_groups=vote_groups,
            winning_proof=winning_proof,
            alternative_proofs=alternative_proofs,
            applied_rules=applied_rules,
            trap_warnings=trap_warnings,
            thinking=thinking,
            elapsed_ms=round((time.perf_counter() - t0) * 1000.0, 2),
            llm_calls_used=llm_calls_used,
            mode=cfg.mode,
            resolved_question=resolved_question,
            abstain_reason=abstain_reason,
            total_samples=total_samples,
        )
        yield ("final", resp.to_dict(), resp)

    def ask_stream(
        self,
        workspace: Workspace,
        question: str,
        as_of_date: str | None = None,
        *,
        mode: str = "fast",
        question_id: str | None = None,
        budget: InferenceBudget | None = None,
        history: Sequence[dict[str, Any]] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[dict[str, Any]]:
        """Yield structured Anytime Wave Voting progress events ending in `final` or `error`."""
        for event_name, data, _ in self._ask_events(
            workspace,
            question,
            as_of_date=as_of_date,
            mode=mode,
            question_id=question_id,
            budget=budget,
            history=history,
            cancel_event=cancel_event,
            raise_on_error=False,
        ):
            yield {"event": event_name, "data": data}

    def ask(
        self,
        workspace: Workspace,
        question: str,
        as_of_date: str | None = None,
        *,
        mode: str = "fast",
        question_id: str | None = None,
        budget: InferenceBudget | None = None,
        history: Sequence[dict[str, Any]] | None = None,
    ) -> ProofResponse:
        final_resp: ProofResponse | None = None
        for event_name, _data, resp in self._ask_events(
            workspace,
            question,
            as_of_date=as_of_date,
            mode=mode,
            question_id=question_id,
            budget=budget,
            history=history,
            cancel_event=None,
            raise_on_error=True,
        ):
            if event_name == "final" and resp is not None:
                final_resp = resp
        if final_resp is None:
            raise RuntimeError("ProofEngine did not emit a final response")
        return final_resp

    def run_custom_sql(
        self,
        workspace: Workspace,
        sql: str,
        *,
        timeout: float | None = None,
        max_rows: int = 2000,
    ) -> SqlExecutionProof:
        """Execute user-supplied SQL in the read-only DuckDB sandbox for SQL Playground."""
        t0 = time.perf_counter()
        eff_timeout = float(timeout if timeout is not None else self.sql_timeout_s)
        try:
            clean_sql = sqlexec.validate_readonly_sql(sql, allow_from_first=False)
        except Exception as exc:
            return SqlExecutionProof(
                sql=str(sql or "").strip(),
                error=str(exc),
                elapsed_ms=round((time.perf_counter() - t0) * 1000.0, 2),
            )

        try:
            lineage = sqlexec.extract_sql_lineage(clean_sql)
            names, rows = sqlexec.run_sql(workspace.db, clean_sql, timeout=eff_timeout)
            if len(rows) > max_rows:
                raise ValueError(f"result too large (>{max_rows} rows)")
            mf = values.missing_filters(clean_sql, self._get_known(workspace))
            return SqlExecutionProof(
                sql=clean_sql,
                columns=names,
                rows=rows[: self.preview_rows_limit],
                total_rows_returned=len(rows),
                elapsed_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                error=None,
                missing_filter_values=mf,
                lineage=lineage,
            )
        except Exception as exc:
            return SqlExecutionProof(
                sql=clean_sql,
                error=str(exc),
                elapsed_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                lineage=sqlexec.extract_sql_lineage(clean_sql),
            )
