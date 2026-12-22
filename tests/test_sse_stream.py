"""Tests for real SSE streaming (`ProofEngine.ask_stream` and `POST /api/workspaces/{id}/ask/stream`)."""
from __future__ import annotations

import json
import textwrap
import threading

from fastapi.testclient import TestClient
from src import api, contracts, llm
from src import engine as proof_engine
from src.workspace import WorkspaceManager

SAMPLE_ORDERS_CSV = textwrap.dedent(
    """\
    Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền,Trạng thái
    DH01,05/01/2026,Cà phê sữa đá,2,60000,Hoàn thành
    DH02,06/01/2026,Trà đào,1,35000,Hoàn thành
    DH03,07/01/2026,Cà phê đen,1,25000,Hủy
    """
).encode("utf-8")


class _ScriptedEngine:
    supports_thinking = True
    SamplingParams = llm.ChatParams

    def __init__(self, handler) -> None:
        self._handler = handler
        self.calls: list[dict] = []

    def params(self, **kw):
        return llm.ChatParams(**kw)

    def chat(self, chats, params, *, thinking=False, timeout_s=None, total_timeout_s=None):
        idx = len(self.calls)
        rec = {
            "chats": chats,
            "params": params,
            "thinking": thinking,
            "timeout_s": timeout_s,
            "total_timeout_s": total_timeout_s,
        }
        self.calls.append(rec)
        return self._handler(idx, rec)


def _parse_sse(raw: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data_lines.append(line.split(":", 1)[1].strip())
        if data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


def _make_ws(tmp_path):
    shop_dir = tmp_path / "shop_in"
    shop_dir.mkdir(parents=True, exist_ok=True)
    (shop_dir / "orders.csv").write_bytes(SAMPLE_ORDERS_CSV)
    mgr = WorkspaceManager(tmp_path / "workspaces")
    return mgr, mgr.create("sse_ws", [shop_dir], build_views=False)


def test_ask_stream_fast_early_stop_sequence(tmp_path):
    good = (
        "TYPE: number\n```sql\n"
        'SELECT SUM("Thành tiền") FROM orders WHERE "Trạng thái" = \'Hoàn thành\'\n```'
    )
    eng = _ScriptedEngine(
        lambda idx, rec: [
            llm.ChatOutput(
                outputs=[llm.ChatChoice(text=good, content=good) for _ in range(rec["params"].n)]
            )
        ]
    )
    pe = proof_engine.ProofEngine(eng)
    _, ws = _make_ws(tmp_path)
    with ws:
        events = list(pe.ask_stream(ws, "Tổng doanh thu đơn hoàn thành?", as_of_date="2026-01-31", mode="fast"))

    names = [e["event"] for e in events]
    assert names == ["wave_start", "sample_done", "sample_done", "vote_update", "final"]
    assert events[0]["data"]["wave"] == 1
    assert events[1]["data"]["ok"] is True
    assert events[3]["data"]["early_stop"] is True
    assert events[3]["data"]["confidence"] == 1.0
    final = events[-1]["data"]
    assert final["status"] == "answered"
    assert final["answer"] == 95000
    assert final["llm_calls_used"] == 2
    assert final["winning_proof"]["lineage"]["tables"] == ["orders"]


def test_ask_stream_wave2_escalation_rewrite_and_cancel(tmp_path):
    ans_a = (
        "TYPE: number\n```sql\n"
        'SELECT SUM("Thành tiền") FROM orders WHERE "Trạng thái" = \'Hoàn thành\'\n```'
    )
    ans_b = 'TYPE: number\n```sql\nSELECT SUM("Thành tiền") FROM orders\n```'

    def _escalate_handler(idx, rec):
        sys_msg = rec["chats"][0][0]["content"]
        if "viết lại thành DUY NHẤT 1 câu hỏi" in sys_msg:
            txt = "Tổng doanh thu các đơn hàng hoàn thành?"
            return [llm.ChatOutput(outputs=[llm.ChatChoice(text=txt, content=txt)])]
        if not rec["thinking"]:
            return [
                llm.ChatOutput(
                    outputs=[
                        llm.ChatChoice(text=ans_a, content=ans_a),
                        llm.ChatChoice(text=ans_b, content=ans_b),
                    ]
                )
            ]
        return [
            llm.ChatOutput(
                outputs=[
                    llm.ChatChoice(text=ans_a, content=ans_a),
                    llm.ChatChoice(text=ans_a, content=ans_a),
                ]
            )
        ]

    eng = _ScriptedEngine(_escalate_handler)
    pe = proof_engine.ProofEngine(eng)
    history = [
        {
            "question": "Tổng doanh thu?",
            "response": {"status": "answered", "answer": 95000, "winning_proof": {"sql": "SELECT 95000"}},
        }
    ]
    _, ws = _make_ws(tmp_path)
    with ws:
        events = list(
            pe.ask_stream(
                ws,
                "Còn đơn hoàn thành thì sao?",
                as_of_date="2026-01-31",
                mode="fast",
                history=history,
            )
        )
        names = [e["event"] for e in events]
        assert names == [
            "rewrite",
            "wave_start",
            "sample_done",
            "sample_done",
            "vote_update",
            "wave_start",
            "sample_done",
            "sample_done",
            "vote_update",
            "final",
        ]
        assert events[0]["data"]["rewritten"] is True
        assert events[4]["data"]["early_stop"] is False
        assert events[5]["data"]["wave"] == 2
        assert events[5]["data"]["thinking"] is True
        final = events[-1]["data"]
        assert final["answer"] == 95000
        assert final["confidence"] == 0.75
        assert final["llm_calls_used"] <= contracts.FAST_BUDGET.max_llm_calls

        # Mid-stream cancellation stops before Wave 2 executes
        cancel = threading.Event()
        eng_cancel = _ScriptedEngine(
            lambda idx, rec: [
                llm.ChatOutput(
                    outputs=[
                        llm.ChatChoice(text=ans_a, content=ans_a),
                        llm.ChatChoice(text=ans_b, content=ans_b),
                    ]
                )
            ]
        )
        pe_cancel = proof_engine.ProofEngine(eng_cancel)
        seen_cancel: list[str] = []
        for ev in pe_cancel.ask_stream(ws, "Tổng doanh thu?", mode="fast", cancel_event=cancel):
            seen_cancel.append(ev["event"])
            if ev["event"] == "vote_update":
                cancel.set()
        assert "wave_start" in seen_cancel
        assert seen_cancel[-1] == "vote_update"
        assert len(eng_cancel.calls) == 1  # Wave 2 never called


def test_api_ask_stream_sse_headers_persistence_and_errors(tmp_path):
    good = (
        "TYPE: number\n```sql\n"
        'SELECT SUM("Thành tiền") FROM orders WHERE "Trạng thái" = \'Hoàn thành\'\n```'
    )
    eng = _ScriptedEngine(
        lambda idx, rec: [
            llm.ChatOutput(
                outputs=[llm.ChatChoice(text=good, content=good) for _ in range(rec["params"].n)]
            )
        ]
    )
    mgr = WorkspaceManager(tmp_path / "workspaces")
    settings = api.SheetProofSettings(
        openai_base_url="",
        openai_api_key="",
        model_name="",
        sheetproof_workspaces_dir=str(tmp_path / "workspaces"),
        sheetproof_fewshot_path=str(tmp_path / "none.jsonl"),
    )
    app = api.create_app(settings=settings, workspace_manager=mgr, engine=eng)
    client = TestClient(app)

    assert (
        client.post(
            "/api/workspaces",
            data={"workspace_id": "stream_ws"},
            files=[("files", ("orders.csv", SAMPLE_ORDERS_CSV, "text/csv"))],
        ).status_code
        == 201
    )

    # Pre-stream validation errors return standard HTTP status codes
    assert client.post("/api/workspaces/missing_ws/ask/stream", json={"question": "hi"}).status_code == 404
    assert client.post("/api/workspaces/stream_ws/ask/stream", json={"question": "   "}).status_code == 400
    assert (
        client.post(
            "/api/workspaces/stream_ws/ask/stream",
            json={"question": "hi", "as_of_date": "not-a-date"},
        ).status_code
        == 400
    )

    # Create a dedicated conversation and stream into it
    conv_id = client.post("/api/workspaces/stream_ws/conversations", json={"title": "SSE Thread"}).json()["id"]
    with client.stream(
        "POST",
        "/api/workspaces/stream_ws/ask/stream",
        json={"question": "Tổng doanh thu?", "mode": "fast", "conversation_id": conv_id},
    ) as resp:
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/event-stream")
        assert "no-cache" in resp.headers.get("cache-control", "")
        assert resp.headers.get("x-accel-buffering") == "no"
        assert resp.headers.get("x-conversation-id") == conv_id
        raw_body = "".join(resp.iter_text())

    frames = _parse_sse(raw_body)
    assert [name for name, _ in frames] == ["wave_start", "sample_done", "sample_done", "vote_update", "final"]
    assert frames[-1][1]["answer"] == 95000
    assert frames[-1][1]["winning_proof"]["lineage"]["tables"] == ["orders"]

    # Persisted into SQLite conversation messages (NOT default conversation)
    msgs = client.get(f"/api/conversations/{conv_id}/messages").json()["messages"]
    assert len(msgs) == 2
    assert msgs[0]["role"] == "user"
    assert msgs[1]["role"] == "assistant"
    assert msgs[1]["proof"]["answer"] == 95000
    assert client.get("/api/workspaces/stream_ws/history").json()["turns"] == []

    # Unconfigured LLM fails pre-stream with 503
    app_no_llm = api.create_app(
        settings=api.SheetProofSettings(
            openai_base_url="",
            openai_api_key="",
            model_name="",
            sheetproof_workspaces_dir=str(tmp_path / "workspaces"),
            sheetproof_fewshot_path=str(tmp_path / "none.jsonl"),
        ),
        workspace_manager=mgr,
    )
    assert TestClient(app_no_llm).post("/api/workspaces/stream_ws/ask/stream", json={"question": "hi"}).status_code == 503

    # Upstream LLMError inside stream yields SSE `error` event cleanly
    eng_fail = _ScriptedEngine(lambda idx, rec: (_ for _ in ()).throw(llm.LLMHTTPError("boom", status_code=500)))
    app_err = api.create_app(settings=settings, workspace_manager=mgr, engine=eng_fail)
    with TestClient(app_err).stream(
        "POST",
        "/api/workspaces/stream_ws/ask/stream",
        json={"question": "Tổng doanh thu?", "mode": "fast"},
    ) as resp_err:
        assert resp_err.status_code == 200
        err_frames = _parse_sse("".join(resp_err.iter_text()))
    assert err_frames[-1][0] == "error"
    assert err_frames[-1][1]["status_code"] == 502
