"""Unit and integration tests for SheetProof's thin stateless FastAPI backend (`src/api.py`)."""
from __future__ import annotations

import textwrap

from fastapi.testclient import TestClient
from src import api, llm
from src.workspace import WorkspaceManager

SAMPLE_ORDERS_CSV = textwrap.dedent(
    """\
    BÁO CÁO BÁN HÀNG,,,,,
    Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền,Trạng thái
    DH01,05/01/2026,Set trà sữa,1,45000,Hoàn thành
    DH02,06/01/2026,Update ghi chú,1,30000,Hoàn thành
    DH03,07/01/2026,Cà phê đen,2,50000,Hoàn thành
    DH04,08/01/2026,Trà đào,1,35000,Hủy
    Tổng cộng,,,5,160000,
    """
).encode("utf-8")

SAMPLE_CALENDAR_CSV = textwrap.dedent(
    """\
    date,is_holiday
    2026-01-05,false
    2026-01-06,false
    """
).encode("utf-8")

SAMPLE_RULEBOOK = textwrap.dedent(
    """\
    # Rulebook Demo
    | Tiêu chí | Quy tắc |
    | --- | --- |
    | Doanh thu | Chỉ tính đơn có Trạng thái = 'Hoàn thành'. |
    """
)


class _MockConsensusEngine:
    """Deterministic mock LLM engine returning clean consensus SQL."""

    supports_thinking = True
    SamplingParams = llm.ChatParams

    def __init__(self, reply: str) -> None:
        self._reply = reply
        self.calls: list[int] = []

    def params(self, **kw):
        return llm.ChatParams(**kw)

    def chat(self, chats, params, *, thinking=False, lora=False, prefill=False):
        n = getattr(params, "n", 1) if params is not None else 1
        self.calls.append(len(chats) * n)
        return [
            llm.ChatOutput(
                outputs=[llm.ChatChoice(text=self._reply, content=self._reply) for _ in range(n)]
            )
            for _ in chats
        ]


def _make_settings(tmp_path, **overrides) -> api.SheetProofSettings:
    defaults = {
        "openai_base_url": "",
        "openai_api_key": "",
        "model_name": "",
        "sheetproof_workspaces_dir": str(tmp_path / "workspaces"),
        "sheetproof_fewshot_path": str(tmp_path / "no_fewshot.jsonl"),
        "sheetproof_cors_origins": "http://localhost:5173",
    }
    defaults.update(overrides)
    return api.SheetProofSettings(**defaults)


def _upload_sample(client: TestClient, workspace_id: str = "demo_ws", **form_extra):
    data = {"workspace_id": workspace_id}
    data.update(form_extra)
    files = [
        ("files", ("orders.csv", SAMPLE_ORDERS_CSV, "text/csv")),
    ]
    return client.post("/api/workspaces", data=data, files=files)


def test_health_and_zero_llm_boot(tmp_path):
    settings = _make_settings(tmp_path, openai_api_key="dummy-never-leak")
    app = api.create_app(settings=settings, workspace_manager=WorkspaceManager(tmp_path / "workspaces"))
    client = TestClient(app)

    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert "dummy-never-leak" not in r_health.text
    payload = r_health.json()
    assert payload["status"] == "ok"
    assert payload["llm_configured"] is False
    assert payload["workspaces_count"] == 0
    assert payload["fast_budget"]["max_llm_calls"] == 6
    assert payload["fast_budget"]["max_repairs"] == 1
    assert payload["fast_budget"]["call_timeout_s"] == 30.0
    assert payload["fast_budget"]["total_timeout_s"] == 90.0

    # Upload with default build_views=false works with zero LLM config
    r_up = _upload_sample(client, workspace_id="offline_ws")
    assert r_up.status_code == 201
    assert r_up.json()["semantic_layer"]["has_views"] is False

    # SQL Playground works with zero LLM config
    r_sql = client.post(
        "/api/workspaces/offline_ws/sql",
        json={"sql": 'SELECT count(*) AS cnt FROM orders'},
    )
    assert r_sql.status_code == 200
    assert r_sql.json()["error"] is None
    assert r_sql.json()["rows"] == [[4]]

    # /ask and build_views=true fail cleanly with 503 when LLM is unconfigured
    r_ask = client.post(
        "/api/workspaces/offline_ws/ask",
        json={"question": "Tổng doanh thu là bao nhiêu?"},
    )
    assert r_ask.status_code == 503

    r_bv = _upload_sample(client, workspace_id="bv_ws", build_views="true")
    assert r_bv.status_code == 503


def test_workspace_crud_and_upload_validation(tmp_path):
    settings = _make_settings(tmp_path)
    app = api.create_app(settings=settings, workspace_manager=WorkspaceManager(tmp_path / "workspaces"))
    client = TestClient(app)

    # Create with CSV + verbatim rulebook_file + calendar_file
    r_create = client.post(
        "/api/workspaces",
        data={"workspace_id": "shop_01"},
        files=[
            ("files", ("orders.csv", SAMPLE_ORDERS_CSV, "text/csv")),
            ("rulebook_file", ("rulebook.md", SAMPLE_RULEBOOK.encode("utf-8"), "text/markdown")),
            ("calendar_file", ("calendar.csv", SAMPLE_CALENDAR_CSV, "text/csv")),
        ],
    )
    assert r_create.status_code == 201
    body = r_create.json()
    assert body["workspace_id"] == "shop_01"
    assert body["rulebook"] == SAMPLE_RULEBOOK
    assert any(t["code"] == "EXCLUDED_SUMMARY_ROWS" for t in body["traps"])

    # List workspaces
    r_list = client.get("/api/workspaces")
    assert r_list.status_code == 200
    items = r_list.json()["workspaces"]
    assert len(items) == 1
    assert items[0]["workspace_id"] == "shop_01"
    assert items[0]["has_rulebook"] is True
    assert items[0]["trap_count"] >= 1

    # Get workspace matches created payload
    r_get = client.get("/api/workspaces/shop_01")
    assert r_get.status_code == 200
    assert r_get.json()["rulebook"] == SAMPLE_RULEBOOK
    assert r_get.json()["meta"]["workspace_id"] == "shop_01"

    # Duplicate upload with overwrite=false -> 409
    r_dup = _upload_sample(client, workspace_id="shop_01", overwrite="false")
    assert r_dup.status_code == 409

    # Overwrite=true replaces cleanly
    r_ow = _upload_sample(client, workspace_id="shop_01", overwrite="true")
    assert r_ow.status_code == 201
    assert r_ow.json()["rulebook"] == ""

    # Delete returns 200, subsequent GET returns 404
    r_del = client.delete("/api/workspaces/shop_01")
    assert r_del.status_code == 200
    assert r_del.json() == {"workspace_id": "shop_01", "deleted": True}
    assert client.get("/api/workspaces/shop_01").status_code == 404

    # Disallowed extension -> 400
    r_bad_ext = client.post(
        "/api/workspaces",
        data={"workspace_id": "bad_ext"},
        files=[("files", ("evil.py", b"print(1)", "text/x-python"))],
    )
    assert r_bad_ext.status_code == 400

    # Filename traversal sanitized safely
    r_trav_file = client.post(
        "/api/workspaces",
        data={"workspace_id": "sanitized_ws"},
        files=[("files", ("../../evil.csv", SAMPLE_ORDERS_CSV, "text/csv"))],
    )
    assert r_trav_file.status_code == 201
    assert not (tmp_path / "evil.csv").exists()

    # Providing both rulebook_file and rulebook_text -> 400
    r_both_rb = client.post(
        "/api/workspaces",
        data={"workspace_id": "both_rb", "rulebook_text": "# Text"},
        files=[
            ("files", ("orders.csv", SAMPLE_ORDERS_CSV, "text/csv")),
            ("rulebook_file", ("rulebook.md", b"# File", "text/markdown")),
        ],
    )
    assert r_both_rb.status_code == 400

    # Upload exceeding size cap -> 413
    small_settings = _make_settings(tmp_path, sheetproof_max_upload_bytes=100)
    small_app = api.create_app(
        settings=small_settings,
        workspace_manager=WorkspaceManager(tmp_path / "workspaces_small"),
    )
    small_client = TestClient(small_app)
    r_big = _upload_sample(small_client, workspace_id="too_big")
    assert r_big.status_code == 413


def test_path_traversal_and_invalid_workspace_id_rejected(tmp_path):
    settings = _make_settings(tmp_path)
    app = api.create_app(settings=settings, workspace_manager=WorkspaceManager(tmp_path / "workspaces"))
    client = TestClient(app)

    for bad_id in ("bad..id", ".hidden", "a%2Fb", "../escape"):
        assert _upload_sample(client, workspace_id=bad_id).status_code == 400
        assert client.get(f"/api/workspaces/{bad_id}").status_code in (400, 404)
        assert client.delete(f"/api/workspaces/{bad_id}").status_code in (400, 404)
        assert client.post(
            f"/api/workspaces/{bad_id}/ask",
            json={"question": "test?"},
        ).status_code in (400, 404)
        assert client.post(
            f"/api/workspaces/{bad_id}/sql",
            json={"sql": "SELECT 1"},
        ).status_code in (400, 404)


def test_ask_endpoint_mock_llm_fast_early_stop_and_guard1(tmp_path):
    reply = (
        "TYPE: number\n"
        "```sql\n"
        'SELECT SUM("Thành tiền") FROM orders WHERE "Trạng thái" = \'Hoàn thành\'\n'
        "```"
    )
    mock_eng = _MockConsensusEngine(reply)
    settings = _make_settings(tmp_path)
    app = api.create_app(
        settings=settings,
        workspace_manager=WorkspaceManager(tmp_path / "workspaces"),
        engine=mock_eng,
    )
    client = TestClient(app)

    r_up = _upload_sample(client, workspace_id="qa_ws", rulebook_text=SAMPLE_RULEBOOK)
    assert r_up.status_code == 201

    assert client.get("/api/health").json()["llm_configured"] is True

    # Guard 1: fast mode Wave 1 2/2 clean consensus early-stops at 2 LLM calls
    r_ask = client.post(
        "/api/workspaces/qa_ws/ask",
        json={"question": "Tổng doanh thu là bao nhiêu?", "mode": "fast", "as_of_date": "2026-01-31"},
    )
    assert r_ask.status_code == 200
    ans = r_ask.json()
    assert ans["status"] == "answered"
    assert ans["answer"] == 125000
    assert ans["llm_calls_used"] == 2
    assert ans["mode"] == "fast"
    assert ans["winning_proof"] is not None
    assert "orders" in ans["winning_proof"]["sql"]
    assert any("Doanh thu" in line for line in ans["applied_rules"])
    assert any(w["code"] == "EXCLUDED_SUMMARY_ROWS" for w in ans["trap_warnings"])

    # Invalid mode -> 422
    assert client.post(
        "/api/workspaces/qa_ws/ask",
        json={"question": "Doanh thu?", "mode": "turbo"},
    ).status_code == 422

    # Malformed as_of_date -> 400
    assert client.post(
        "/api/workspaces/qa_ws/ask",
        json={"question": "Doanh thu?", "as_of_date": "2026/01/01"},
    ).status_code == 400

    # Blank question -> 400
    assert client.post(
        "/api/workspaces/qa_ws/ask",
        json={"question": "   "},
    ).status_code == 400


def test_sql_playground_vietnamese_replace_and_guard2_blocks(tmp_path):
    settings = _make_settings(tmp_path)
    app = api.create_app(settings=settings, workspace_manager=WorkspaceManager(tmp_path / "workspaces"))
    client = TestClient(app)

    assert _upload_sample(client, workspace_id="sql_ws").status_code == 201

    # Positive Vietnamese accent-stripping with replace(...)
    r_vn = client.post(
        "/api/workspaces/sql_ws/sql",
        json={
            "sql": (
                "SELECT replace(strip_accents(lower(\"Tên hàng\")), 'đ', 'd') AS ten "
                "FROM orders WHERE \"Mã đơn\" = 'DH04'"
            )
        },
    )
    assert r_vn.status_code == 200
    vn_body = r_vn.json()
    assert vn_body["error"] is None
    assert vn_body["columns"] == ["ten"]
    assert vn_body["rows"] == [["tra dao"]]

    # Guard 2: every dangerous SQL query must return 400 with detail and proof.error
    blocked = [
        "INSERT INTO orders VALUES ('X', NULL, 'Y', 1, 1, 'Hoàn thành', 99, 'a', '')",
        "UPDATE orders SET \"Thành tiền\" = 0",
        "DELETE FROM orders",
        "CREATE TABLE evil(a INT)",
        "DROP TABLE orders",
        "ATTACH ':memory:' AS x",
        "COPY orders TO '/tmp/x.csv'",
        "LOAD httpfs",
        "PRAGMA database_list",
        "SET enable_external_access = true",
        "SELECT * FROM read_csv('/etc/hosts')",
        "SELECT 1; DROP TABLE orders",
    ]
    for bad_sql in blocked:
        r_bad = client.post("/api/workspaces/sql_ws/sql", json={"sql": bad_sql})
        assert r_bad.status_code == 400, f"Expected 400 for {bad_sql!r}, got {r_bad.status_code}: {r_bad.text}"
        err_body = r_bad.json()
        assert err_body["detail"]
        assert err_body["proof"]["error"]

    # Valid read-only SQL with nonexistent column returns 200 with error field populated
    r_runtime_err = client.post(
        "/api/workspaces/sql_ws/sql",
        json={"sql": "SELECT nope_col FROM orders"},
    )
    assert r_runtime_err.status_code == 200
    rt_body = r_runtime_err.json()
    assert rt_body["error"] is not None
    assert rt_body["rows"] == []


def test_openapi_303_and_llm_error_handlers(tmp_path):
    class _RaisingEngine:
        supports_thinking = False
        SamplingParams = llm.ChatParams

        def __init__(self, exc: Exception) -> None:
            self._exc = exc

        def params(self, **kw):
            return llm.ChatParams(**kw)

        def chat(self, *args, **kwargs):
            raise self._exc

    class _TimeoutProofEngine:
        def __init__(self) -> None:
            self.engine = None
            self._known_cache = {}

        def ask(self, *args, **kwargs):
            raise llm.LLMTimeoutError("upstream timed out")

    # 1) OpenAPI 3.0.3 for Swagger /docs Choose File rendering
    settings = _make_settings(tmp_path)
    app_http_err = api.create_app(
        settings=settings,
        workspace_manager=WorkspaceManager(tmp_path / "ws_502"),
        engine=_RaisingEngine(llm.LLMHTTPError('HTTP 400: Unknown name "seed"', status_code=400)),
    )
    c_http_err = TestClient(app_http_err, raise_server_exceptions=False)
    assert c_http_err.get("/openapi.json").json()["openapi"] == "3.0.3"

    assert _upload_sample(c_http_err, workspace_id="err_ws").status_code == 201
    r_502_http = c_http_err.post(
        "/api/workspaces/err_ws/ask",
        json={"question": "Tổng doanh thu?"},
    )
    assert r_502_http.status_code == 502
    assert "seed" in r_502_http.json()["detail"]

    # 2) Plain LLMError -> 502 Bad Gateway
    app_llm_err = api.create_app(
        settings=settings,
        workspace_manager=WorkspaceManager(tmp_path / "ws_502_plain"),
        engine=_RaisingEngine(llm.LLMError("upstream bad payload")),
    )
    c_llm_err = TestClient(app_llm_err, raise_server_exceptions=False)
    assert _upload_sample(c_llm_err, workspace_id="err_ws2").status_code == 201
    r_502_plain = c_llm_err.post(
        "/api/workspaces/err_ws2/ask",
        json={"question": "Tổng doanh thu?"},
    )
    assert r_502_plain.status_code == 502
    assert "upstream bad payload" in r_502_plain.json()["detail"]

    # 3) LLMTimeoutError -> 504 Gateway Timeout (both build_views=true and /ask)
    app_to_bv = api.create_app(
        settings=settings,
        workspace_manager=WorkspaceManager(tmp_path / "ws_504_bv"),
        engine=_RaisingEngine(llm.LLMTimeoutError("view draft timed out")),
    )
    c_to_bv = TestClient(app_to_bv, raise_server_exceptions=False)
    r_504_bv = _upload_sample(c_to_bv, workspace_id="to_ws", build_views="true")
    assert r_504_bv.status_code == 504
    assert "timed out" in r_504_bv.json()["detail"]

    app_to_ask = api.create_app(
        settings=settings,
        workspace_manager=WorkspaceManager(tmp_path / "ws_504_ask"),
        engine=_RaisingEngine(llm.LLMTimeoutError("upstream timed out")),
        proof_engine=_TimeoutProofEngine(),
    )
    c_to_ask = TestClient(app_to_ask, raise_server_exceptions=False)
    assert _upload_sample(c_to_ask, workspace_id="to_ws2").status_code == 201
    r_504_ask = c_to_ask.post(
        "/api/workspaces/to_ws2/ask",
        json={"question": "Tổng doanh thu?"},
    )
    assert r_504_ask.status_code == 504
    assert "upstream timed out" in r_504_ask.json()["detail"]


def test_history_jsonl_append_read_clear_and_validation(tmp_path):
    mock_eng = _MockConsensusEngine("```sql\nSELECT 125000 AS total\n```")
    app = api.create_app(
        settings=_make_settings(
            tmp_path,
            openai_base_url="http://mock.local/v1",
            model_name="mock-model",
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_hist"),
        engine=mock_eng,
    )
    client = TestClient(app)
    assert _upload_sample(client, workspace_id="hist_ws").status_code == 201

    # Initially empty
    r0 = client.get("/api/workspaces/hist_ws/history")
    assert r0.status_code == 200
    assert r0.json()["turns"] == []

    # Ask appends turn to history.jsonl
    r_ask = client.post(
        "/api/workspaces/hist_ws/ask",
        json={"question": "Doanh thu?", "mode": "fast"},
    )
    assert r_ask.status_code == 200
    ask_payload = r_ask.json()

    r1 = client.get("/api/workspaces/hist_ws/history")
    assert r1.status_code == 200
    turns = r1.json()["turns"]
    assert len(turns) == 1
    assert turns[0]["question"] == "Doanh thu?"
    assert turns[0]["mode"] == "fast"
    assert turns[0]["response"]["question_id"] == ask_payload["question_id"]
    assert (tmp_path / "ws_hist" / "app.db").is_file()

    # Clear removes history cleanly
    r_del = client.delete("/api/workspaces/hist_ws/history")
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] is True
    assert client.get("/api/workspaces/hist_ws/history").json()["turns"] == []

    # 404 for unknown workspace, 400 for path traversal
    assert client.get("/api/workspaces/missing_ws/history").status_code == 404
    assert client.delete("/api/workspaces/missing_ws/history").status_code == 404
    assert client.get("/api/workspaces/..%2Fetc/history").status_code in (400, 404)


def test_build_semantic_endpoint_validation_and_mock_build(tmp_path):
    # 1) Unconfigured LLM -> 503
    app_no_llm = api.create_app(
        settings=_make_settings(tmp_path),
        workspace_manager=WorkspaceManager(tmp_path / "ws_sem_nollm"),
    )
    c_no_llm = TestClient(app_no_llm)
    assert _upload_sample(c_no_llm, workspace_id="sem_ws").status_code == 201
    assert (
        c_no_llm.post(
            "/api/workspaces/sem_ws/build-semantic",
            json={"build_views": False, "build_debts": False},
        ).status_code
        == 400
    )
    assert (
        c_no_llm.post(
            "/api/workspaces/sem_ws/build-semantic",
            json={"build_views": True, "build_debts": False},
        ).status_code
        == 503
    )

    # 2) Configured mock LLM -> builds semantic layer & updates workspace
    view_sql = (
        "```sql\n"
        'SELECT "Mã đơn" AS order_id, "Ngày" AS order_date, "Tên hàng" AS product, '
        '"Số lượng" AS qty, "Thành tiền" AS amount, "Trạng thái" AS status, '
        "false AS is_cancelled, false AS is_returned "
        'FROM "orders"\n'
        "```"
    )
    mock_eng = _MockConsensusEngine(view_sql)
    app_ok = api.create_app(
        settings=_make_settings(
            tmp_path,
            openai_base_url="http://mock.local/v1",
            model_name="mock-model",
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_sem_ok"),
        engine=mock_eng,
    )
    c_ok = TestClient(app_ok)
    assert _upload_sample(c_ok, workspace_id="sem_ok").status_code == 201
    r_build = c_ok.post(
        "/api/workspaces/sem_ok/build-semantic",
        json={"build_views": True, "build_debts": False},
    )
    assert r_build.status_code == 200
    payload = r_build.json()
    assert payload["workspace_id"] == "sem_ok"
    assert "semantic_layer" in payload
    assert c_ok.post("/api/workspaces/missing/build-semantic", json={"build_views": True}).status_code == 404


def test_ask_multiturn_history_rewrite_and_opt_out(tmp_path):
    class _MultiTurnMockEngine:
        supports_thinking = False
        SamplingParams = llm.ChatParams

        def __init__(self) -> None:
            self.rewrite_seen_history: list[str] = []

        def params(self, **kw):
            return llm.ChatParams(**kw)

        def chat(self, chats, params, *, thinking=False, lora=False, prefill=False):
            sys_msg = chats[0][0]["content"] if chats and chats[0] else ""
            if "viết lại thành DUY NHẤT 1 câu hỏi" in sys_msg:
                self.rewrite_seen_history.append(chats[0][-1]["content"])
                txt = "Có bao nhiêu đơn hàng có trạng thái Hủy?"
                return [llm.ChatOutput(outputs=[llm.ChatChoice(text=txt, content=txt)])]
            n = getattr(params, "n", 1) if params is not None else 1
            user_msg = chats[0][-1]["content"] if chats and chats[0] else ""
            q_section = user_msg.split("QUESTION:", 1)[-1] if "QUESTION:" in user_msg else user_msg
            if "Hủy" in q_section:
                sql = "TYPE: number\n```sql\nSELECT COUNT(*) FROM orders WHERE \"Trạng thái\" = 'Hủy'\n```"
            else:
                sql = "TYPE: number\n```sql\nSELECT COUNT(*) FROM orders WHERE \"Trạng thái\" = 'Hoàn thành'\n```"
            return [
                llm.ChatOutput(outputs=[llm.ChatChoice(text=sql, content=sql) for _ in range(n)])
                for _ in chats
            ]

    mock_eng = _MultiTurnMockEngine()
    app = api.create_app(
        settings=_make_settings(
            tmp_path,
            openai_base_url="http://mock.local/v1",
            model_name="mock-model",
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_mt"),
        engine=mock_eng,
    )
    client = TestClient(app)
    assert _upload_sample(client, workspace_id="mt_ws").status_code == 201

    # Turn 1: standalone -> no rewrite
    r1 = client.post(
        "/api/workspaces/mt_ws/ask",
        json={"question": "Có bao nhiêu đơn hàng có trạng thái Hoàn thành?"},
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["resolved_question"] is None
    assert d1["answer"] == 3
    assert len(mock_eng.rewrite_seen_history) == 0

    # Turn 2: follow-up -> triggers rewrite using history.jsonl and stores resolved_question
    r2 = client.post(
        "/api/workspaces/mt_ws/ask",
        json={"question": "Còn trạng thái Hủy thì sao?"},
    )
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["resolved_question"] == "Có bao nhiêu đơn hàng có trạng thái Hủy?"
    assert d2["answer"] == 1
    assert d2["llm_calls_used"] == 3
    assert len(mock_eng.rewrite_seen_history) == 1
    assert "Hoàn thành" in mock_eng.rewrite_seen_history[0]

    turns = client.get("/api/workspaces/mt_ws/history").json()["turns"]
    assert len(turns) == 2
    assert turns[1]["resolved_question"] == "Có bao nhiêu đơn hàng có trạng thái Hủy?"

    # use_history=False disables rewrite even for follow-up wording
    r3 = client.post(
        "/api/workspaces/mt_ws/ask",
        json={"question": "Còn trạng thái Hủy?", "use_history": False},
    )
    assert r3.status_code == 200
    assert r3.json()["resolved_question"] is None
    assert len(mock_eng.rewrite_seen_history) == 1

    # Deleting history resets follow-up context
    assert client.delete("/api/workspaces/mt_ws/history").status_code == 200
    r4 = client.post(
        "/api/workspaces/mt_ws/ask",
        json={"question": "Còn trạng thái Hủy?"},
    )
    assert r4.status_code == 200
    assert r4.json()["resolved_question"] is None
    assert len(mock_eng.rewrite_seen_history) == 1


def test_transcribe_endpoint_mime_limits_and_errors(tmp_path, monkeypatch):
    import requests as req_mod

    # 1) Missing API key -> 503
    app_nokey = api.create_app(
        settings=_make_settings(tmp_path, openai_api_key=""),
        workspace_manager=WorkspaceManager(tmp_path / "ws_tr_nokey"),
    )
    c_nokey = TestClient(app_nokey)
    assert _upload_sample(c_nokey, workspace_id="tr_ws").status_code == 201
    r_503 = c_nokey.post(
        "/api/workspaces/tr_ws/transcribe",
        files={"audio": ("dictate.webm", b"\x1a\x45\xdf\xa3data", "audio/webm;codecs=opus")},
    )
    assert r_503.status_code == 503

    # 2) Configured key -> mock Gemini generateContent
    captured: list[dict] = []

    class _FakeResp:
        def __init__(self, status_code: int, payload: dict | None = None, text: str = ""):
            self.status_code = status_code
            self._payload = payload
            self.text = text

        def json(self):
            if self._payload is None:
                raise ValueError("bad json")
            return self._payload

    def _fake_post(url, *, headers=None, json=None, timeout=None):
        captured.append({"url": url, "headers": headers, "json": json, "timeout": timeout})
        return _FakeResp(
            200,
            {"candidates": [{"content": {"parts": [{"text": '"Doanh thu tháng vừa rồi"'}]}}]},
        )

    monkeypatch.setattr(req_mod, "post", _fake_post)

    app_ok = api.create_app(
        settings=_make_settings(
            tmp_path,
            openai_api_key="secret-gemini-key-test",
            sheetproof_max_audio_bytes=1024,
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_tr_ok"),
    )
    client = TestClient(app_ok)
    assert _upload_sample(client, workspace_id="tr_ok").status_code == 201

    r_ok = client.post(
        "/api/workspaces/tr_ok/transcribe",
        files={"audio": ("dictate.webm", b"fake-audio-bytes", "audio/webm;codecs=opus")},
    )
    assert r_ok.status_code == 200
    assert r_ok.json() == {
        "text": "Doanh thu tháng vừa rồi",
        "model": "models/gemini-transcribe-1",
    }
    assert captured[0]["url"].endswith("/models/gemini-transcribe-1:generateContent")
    assert captured[0]["headers"]["x-goog-api-key"] == "secret-gemini-key-test"
    assert "secret-gemini-key-test" not in captured[0]["url"]
    parts = captured[0]["json"]["contents"][0]["parts"]
    assert parts[1]["inlineData"]["mimeType"] == "audio/webm"  # ;codecs=opus stripped!
    assert "orders" in parts[0]["text"]  # schema context injected

    # Missing workspace -> 404
    assert (
        client.post(
            "/api/workspaces/no_such_ws/transcribe",
            files={"audio": ("dictate.webm", b"abc", "audio/webm")},
        ).status_code
        == 404
    )

    # Unsupported extension/MIME -> 400
    assert (
        client.post(
            "/api/workspaces/tr_ok/transcribe",
            files={"audio": ("note.txt", b"hello", "text/plain")},
        ).status_code
        == 400
    )

    # Empty audio -> 400
    assert (
        client.post(
            "/api/workspaces/tr_ok/transcribe",
            files={"audio": ("dictate.wav", b"", "audio/wav")},
        ).status_code
        == 400
    )

    # Oversized audio -> 413
    assert (
        client.post(
            "/api/workspaces/tr_ok/transcribe",
            files={"audio": ("big.webm", b"x" * 2048, "audio/webm")},
        ).status_code
        == 413
    )

    # Silent empty candidates -> ""
    monkeypatch.setattr(req_mod, "post", lambda *a, **kw: _FakeResp(200, {"candidates": [{"finishReason": "STOP"}]}))
    r_silent = client.post(
        "/api/workspaces/tr_ok/transcribe",
        files={"audio": ("silent.wav", b"0000", "audio/wav")},
    )
    assert r_silent.status_code == 200
    assert r_silent.json()["text"] == ""

    # Upstream 500 -> 502 (never leaks api key)
    monkeypatch.setattr(
        req_mod,
        "post",
        lambda *a, **kw: _FakeResp(500, text="boom secret-gemini-key-test"),
    )
    r_502 = client.post(
        "/api/workspaces/tr_ok/transcribe",
        files={"audio": ("dictate.wav", b"0000", "audio/wav")},
    )
    assert r_502.status_code == 502
    assert "secret-gemini-key-test" not in r_502.text

    # Timeout -> 504
    def _raise_to(*a, **kw):
        raise req_mod.Timeout("read timed out")

    monkeypatch.setattr(req_mod, "post", _raise_to)
    assert (
        client.post(
            "/api/workspaces/tr_ok/transcribe",
            files={"audio": ("dictate.wav", b"0000", "audio/wav")},
        ).status_code
        == 504
    )


def test_patch_rename_workspace(tmp_path):
    mgr = WorkspaceManager(tmp_path / "workspaces")
    app = api.create_app(settings=_make_settings(tmp_path), workspace_manager=mgr)
    client = TestClient(app)

    r_up = _upload_sample(client, workspace_id="banggia_test", rulebook_text=SAMPLE_RULEBOOK)
    assert r_up.status_code == 201
    assert r_up.json()["display_name"] is None

    r_patch = client.patch(
        "/api/workspaces/banggia_test",
        json={"display_name": "  Bảng giá 2026  "},
    )
    assert r_patch.status_code == 200
    summary = r_patch.json()
    assert summary["workspace_id"] == "banggia_test"
    assert summary["display_name"] == "Bảng giá 2026"

    # Reflected in list and detail endpoints while folder/ID/rulebook remain untouched
    listed = client.get("/api/workspaces").json()["workspaces"]
    assert listed[0]["workspace_id"] == "banggia_test"
    assert listed[0]["display_name"] == "Bảng giá 2026"

    detail = client.get("/api/workspaces/banggia_test").json()
    assert detail["display_name"] == "Bảng giá 2026"
    assert detail["meta"]["display_name"] == "Bảng giá 2026"
    assert detail["rulebook"] == SAMPLE_RULEBOOK

    # Read-only SQL still succeeds
    r_sql = client.post("/api/workspaces/banggia_test/sql", json={"sql": "SELECT count(*) FROM orders"})
    assert r_sql.status_code == 200
    assert r_sql.json()["rows"] == [[4]]

    # Validation & errors
    assert client.patch("/api/workspaces/banggia_test", json={"display_name": "   "}).status_code == 400
    assert client.patch("/api/workspaces/banggia_test", json={"display_name": "a\nb"}).status_code == 400
    assert client.patch("/api/workspaces/..bad", json={"display_name": "Nope"}).status_code == 400
    assert client.patch("/api/workspaces/missing_ws", json={"display_name": "Nope"}).status_code == 404


def test_conversations_crud_and_isolated_multiturn_api(tmp_path):
    mock_eng = _MockConsensusEngine("TYPE: number\n```sql\nSELECT 125000 AS total\n```")
    app = api.create_app(
        settings=_make_settings(
            tmp_path,
            openai_base_url="http://mock.local/v1",
            model_name="mock-model",
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_convs"),
        engine=mock_eng,
    )
    client = TestClient(app)
    assert _upload_sample(client, workspace_id="conv_ws").status_code == 201

    assert client.get("/api/workspaces/conv_ws/conversations").json()["conversations"] == []

    r_c1 = client.post("/api/workspaces/conv_ws/conversations", json={"title": "First"})
    assert r_c1.status_code == 201
    c1_id = r_c1.json()["id"]
    r_c2 = client.post("/api/workspaces/conv_ws/conversations", json={"title": "Second"})
    assert r_c2.status_code == 201
    c2_id = r_c2.json()["id"]

    r_ask = client.post(
        "/api/workspaces/conv_ws/ask",
        json={"question": "Doanh thu?", "conversation_id": c1_id},
    )
    assert r_ask.status_code == 200
    assert r_ask.json()["answer"] == 125000

    # Messages scoped strictly to c1
    msgs_c1 = client.get(f"/api/conversations/{c1_id}/messages").json()["messages"]
    assert len(msgs_c1) == 2
    assert client.get(f"/api/conversations/{c2_id}/messages").json()["messages"] == []
    assert client.get("/api/workspaces/conv_ws/history").json()["turns"] == []

    # Cross-workspace or invalid conversation_id rejected
    assert client.post(
        "/api/workspaces/conv_ws/ask",
        json={"question": "hi", "conversation_id": "conv_missing"},
    ).status_code == 404
    assert client.delete(f"/api/conversations/{c1_id}").status_code == 200
    assert client.get(f"/api/conversations/{c1_id}/messages").status_code == 404
    assert client.delete("/api/conversations/..bad").status_code == 400
    assert client.get("/api/workspaces/missing_ws/conversations").status_code == 404


def test_cors_exposes_conversation_id_header(tmp_path):
    app = api.create_app(
        settings=_make_settings(
            tmp_path,
            sheetproof_cors_origins="https://app.example.com",
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_cors"),
    )
    client = TestClient(app)
    resp = client.get("/api/health", headers={"Origin": "https://app.example.com"})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://app.example.com"
    exposed = [h.strip().lower() for h in resp.headers.get("access-control-expose-headers", "").split(",")]
    assert "x-conversation-id" in exposed


def test_optional_bearer_auth_disabled_by_default(tmp_path):
    app = api.create_app(
        settings=_make_settings(tmp_path),
        workspace_manager=WorkspaceManager(tmp_path / "ws_auth_off"),
    )
    client = TestClient(app)
    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["auth_required"] is False
    assert client.get("/api/workspaces").status_code == 200


def test_optional_bearer_auth_with_cors_and_preflight(tmp_path):
    token = "sp-test-token-123456"
    origin = "https://app.example.com"
    app = api.create_app(
        settings=_make_settings(
            tmp_path,
            sheetproof_api_token=token,
            sheetproof_cors_origins=origin,
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_auth_on"),
    )
    client = TestClient(app)

    # Health check is exempt and reports auth_required=True
    r_health = client.get("/api/health", headers={"Origin": origin})
    assert r_health.status_code == 200
    assert r_health.json()["auth_required"] is True
    assert r_health.headers.get("access-control-allow-origin") == origin

    # CORS preflight OPTIONS passes without Authorization
    r_opt = client.options(
        "/api/workspaces",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization",
        },
    )
    assert r_opt.status_code == 200
    assert r_opt.headers.get("access-control-allow-origin") == origin

    # Missing or wrong token returns 401 AND keeps CORS headers for browsers
    r_missing = client.get("/api/workspaces", headers={"Origin": origin})
    assert r_missing.status_code == 401
    assert r_missing.headers.get("www-authenticate") == "Bearer"
    assert r_missing.headers.get("access-control-allow-origin") == origin

    r_wrong = client.get(
        "/api/workspaces",
        headers={"Origin": origin, "Authorization": "Bearer wrong-token"},
    )
    assert r_wrong.status_code == 401
    assert r_wrong.headers.get("access-control-allow-origin") == origin

    # Valid Bearer token succeeds
    r_ok = client.get(
        "/api/workspaces",
        headers={"Origin": origin, "Authorization": f"Bearer {token}"},
    )
    assert r_ok.status_code == 200
    assert r_ok.headers.get("access-control-allow-origin") == origin


def test_structured_logging_and_secret_masking(tmp_path, caplog):
    import json as _json
    import logging

    from src.llm import LLMError

    secret = "AIzaSySecretTestKeyForMasking123456"

    class _BoomEngine:
        def params(self, **kwargs):
            return kwargs

        def chat(self, *args, **kwargs):
            raise LLMError(f"upstream rejected key {secret} and sk-abcdefghijklmnopqrstuvwxyz")

    app = api.create_app(
        settings=_make_settings(
            tmp_path,
            openai_base_url="http://mock.local/v1",
            openai_api_key=secret,
            model_name="mock-model",
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_logs"),
        engine=_BoomEngine(),
    )
    client = TestClient(app)

    with caplog.at_level(logging.INFO, logger="sheetproof.api"):
        assert _upload_sample(client, workspace_id="log_ws").status_code == 201
        r_ask = client.post("/api/workspaces/log_ws/ask", json={"question": "Doanh thu?"})
        assert r_ask.status_code == 502

    joined = "\n".join(rec.getMessage() for rec in caplog.records)
    assert secret not in joined
    assert "sk-abcdefghijklmnopqrstuvwxyz" not in joined
    assert "***" in joined

    http_events = []
    for rec in caplog.records:
        try:
            obj = _json.loads(rec.getMessage())
        except ValueError:
            continue
        if obj.get("event") == "http_request":
            http_events.append(obj)
    assert any(e["method"] == "GET" or e["path"] == "/api/workspaces/log_ws/ask" for e in http_events)
    assert all({"method", "path", "status", "elapsed_ms"} <= set(e.keys()) for e in http_events)


def test_safe_log_detail_redacts_arbitrary_non_prefixed_secret(tmp_path, caplog):
    import logging

    from src.llm import LLMError

    arbitrary_secret = "opaque-vendor-token-9f8e7d6c5b"

    class _BoomEngine:
        def params(self, **kwargs):
            return kwargs

        def chat(self, *args, **kwargs):
            raise LLMError(
                f"upstream rejected {arbitrary_secret}, Bearer tok123.abc, and key=xyz987"
            )

    app = api.create_app(
        settings=_make_settings(
            tmp_path,
            openai_base_url="http://mock.local/v1",
            openai_api_key=arbitrary_secret,
            model_name="mock-model",
        ),
        workspace_manager=WorkspaceManager(tmp_path / "ws_logs_opaque"),
        engine=_BoomEngine(),
    )
    client = TestClient(app)

    with caplog.at_level(logging.INFO, logger="sheetproof.api"):
        assert _upload_sample(client, workspace_id="log_ws_opaque").status_code == 201
        r_ask = client.post("/api/workspaces/log_ws_opaque/ask", json={"question": "Doanh thu?"})
        assert r_ask.status_code == 502

    joined = "\n".join(rec.getMessage() for rec in caplog.records)
    assert arbitrary_secret not in joined
    assert "tok123.abc" not in joined
    assert "xyz987" not in joined
    assert "[redacted sensitive error detail]" in joined
    assert arbitrary_secret not in r_ask.text
    assert "***" in r_ask.text


def test_testclient_uses_httpx2():
    import starlette.testclient as stc

    assert TestClient is stc.TestClient
    assert stc.httpx.__name__ == "httpx2"


def test_api_rejects_dot_workspace_id_on_overwrite_and_preserves_root(tmp_path):
    ws_root = tmp_path / "workspaces"
    ws_root.mkdir()
    sentinel = ws_root / "sentinel.txt"
    sentinel.write_text("do-not-delete", encoding="utf-8")

    app = api.create_app(settings=_make_settings(tmp_path), workspace_manager=WorkspaceManager(ws_root))
    client = TestClient(app)

    r_dot = _upload_sample(client, workspace_id=".", overwrite="true")
    assert r_dot.status_code == 400
    assert sentinel.read_text(encoding="utf-8") == "do-not-delete"

    r_dotdot = _upload_sample(client, workspace_id="..", overwrite="true")
    assert r_dotdot.status_code == 400
    assert sentinel.read_text(encoding="utf-8") == "do-not-delete"
