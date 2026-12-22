"""Unit tests for Stage 4: values, sqlexec trace/guards, hints rule lines, and ProofEngine."""
from __future__ import annotations

import json
import textwrap

import duckdb
import pytest
from src import contracts, hints, llm, sqlexec, values, workspace
from src import engine as proof_engine


def _write_csv(path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(textwrap.dedent(text).lstrip("\n"), encoding="utf-8")


def _create_test_workspace(tmp_path):
    shop_dir = tmp_path / "shop_in"
    shop_dir.mkdir(parents=True)
    _write_csv(
        shop_dir / "orders.csv",
        """
        Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền,Trạng thái
        DH01,05/01/2026,Cà phê sữa đá,2,60000,Hoàn thành
        DH02,06/01/2026,Trà đào cam sả,1,35000,Hoàn thành
        DH03,07/01/2026,Cà phê đen,1,25000,Hủy
        """,
    )
    rulebook = textwrap.dedent(
        """
        # Rulebook SheetProof
        | Luật | Cách tính |
        | --- | --- |
        | Doanh thu ròng | Tổng thành tiền các đơn hoàn thành, loại đơn hủy |
        | Khách hàng | Không tính khách lẻ |
        - **Đơn hàng hợp lệ**: Chỉ giữ đơn không bị hủy và không có dòng trả hàng.
        """
    ).lstrip("\n")
    mgr = workspace.WorkspaceManager(tmp_path / "workspaces")
    return mgr.create("ws_stage4", [shop_dir], rulebook_text=rulebook, build_views=False)


class _ScriptedEngine:
    """Mock LLM engine recording every call and returning scripted ChatChoice lists."""

    supports_thinking = True
    SamplingParams = llm.ChatParams

    def __init__(self, handler) -> None:
        self._handler = handler
        self.calls: list[dict] = []

    def params(self, **kw):
        return llm.ChatParams(**kw)

    def chat(self, chats, params, *, thinking=False, timeout_s=None, total_timeout_s=None):
        call_idx = len(self.calls)
        rec = {
            "chats": chats,
            "params": params,
            "thinking": thinking,
            "timeout_s": timeout_s,
            "total_timeout_s": total_timeout_s,
        }
        self.calls.append(rec)
        return self._handler(call_idx, rec)


# ---------------------------------------------------------------------------
# 1. src/values.py
# ---------------------------------------------------------------------------


def test_values_known_values_and_missing_filters():
    db = duckdb.connect(":memory:")
    db.execute("CREATE TABLE orders AS SELECT 'Cà phê sữa đá' AS item, 'Hoàn thành' AS status")
    db.execute("CREATE TABLE calendar AS SELECT 'Ngày lễ đặc biệt' AS note")
    db.execute("CREATE TABLE orders__excluded AS SELECT 'Dòng footer rác' AS item")

    known = values.known_values(db)
    assert "ca_phe_sua_da" in known
    assert known["ca_phe_sua_da"] == "Cà phê sữa đá"
    assert "ngay_le_dac_biet" not in known
    assert "dong_footer_rac" not in known

    sql = (
        "SELECT * FROM orders "
        "WHERE item = 'Cà phê sữa đá' "
        "AND item = 'Ca phe sua daa' "
        "AND d = '2026-01-15' "
        "AND code = '12345' "
        "AND status = 'Khong ton tai'"
    )
    missing = values.missing_filters(sql, known)
    assert missing == [
        {"value": "Ca phe sua daa", "suggestion": "Cà phê sữa đá"},
        {"value": "Khong ton tai", "suggestion": None},
    ]
    db.close()


# ---------------------------------------------------------------------------
# 2. src/sqlexec.py upgrades
# ---------------------------------------------------------------------------


def test_sqlexec_asks_change_trace_denylist_and_answer_warnings():
    assert sqlexec.asks_change("Tổng đơn có quà tặng theo tầng 2 là bao nhiêu %?") is False
    assert sqlexec.asks_change("Sản phẩm tặng kèm chiếm bao nhiêu %?") is False
    assert sqlexec.asks_change("Doanh thu tháng này tăng bao nhiêu % so với tháng trước?") is True

    db = duckdb.connect(":memory:")
    db.execute("CREATE TABLE t AS SELECT 'Đà Nẵng' AS city, 125000.0 AS amt")

    # trace dict populated and replace(strip_accents(...)) ALLOWED
    tr = {}
    res = sqlexec.execute(
        db,
        "TYPE: number\n```sql\n"
        "SELECT amt FROM t WHERE replace(strip_accents(lower(city)), 'đ', 'd') = 'da nang'\n```",
        "Doanh thu Đà Nẵng?",
        trace=tr,
    )
    assert res == {"type": "number", "answer": 125000}
    assert tr["type"] == "number"
    assert tr["columns"] == ["amt"]
    assert tr["rows"] == [[125000]]
    assert tr["total_rows_returned"] == 1
    assert tr["elapsed_ms"] >= 0.0
    assert "replace(strip_accents" in tr["sql"]

    # Dangerous SQL blocked by hardened denylist & lexer
    for bad_sql in (
        "ATTACH ':memory:' AS m2",
        "COPY t TO '/tmp/x.csv'",
        "LOAD httpfs",
        "PRAGMA database_list",
        "INSERT INTO t VALUES ('x', 1)",
        "SELECT * FROM read_csv('/etc/hosts')",
        "SELECT * FROM read_csv_auto('/etc/hosts')",
        "SELECT 1; DROP TABLE t",
        "/* ok */ PRAGMA database_list",
    ):
        with pytest.raises(ValueError):
            sqlexec.execute(db, f"TYPE: number\n```sql\n{bad_sql}\n```", "")

    # answer_warnings checks
    assert [w.code for w in sqlexec.answer_warnings("number", 12.5)] == ["ANSWER_DECIMAL_VND"]
    assert [w.code for w in sqlexec.answer_warnings("number", 0)] == ["ANSWER_ZERO_VALUE"]
    assert [w.code for w in sqlexec.answer_warnings("table", {"columns": ["a"], "rows": []})] == [
        "ANSWER_EMPTY_RESULT"
    ]
    assert sqlexec.answer_warnings("number", 125000) == []
    db.close()


# ---------------------------------------------------------------------------
# 3. src/hints.py rule_rows & rule_lines
# ---------------------------------------------------------------------------


def test_hints_rule_rows_and_rule_lines():
    rb = textwrap.dedent(
        """
        | Luật | Nội dung |
        | --- | --- |
        | Doanh thu ròng | Tổng đơn hoàn thành, bỏ đơn hủy |
        | Khách hàng | Không đếm khách lẻ |
        | Ngày thứ X | Nhóm theo weekday |
        - **Đơn hàng hợp lệ**: Chỉ giữ đơn không bị hủy và không trả hàng.
        """
    )
    rows = hints.rule_rows(rb)
    assert len(rows) == 4
    matched = hints.rule_lines("Tính doanh thu ròng của đơn hàng hợp lệ vào thứ hai", rows)
    assert any("Doanh thu ròng" in line for line in matched)
    assert any("Đơn hàng hợp lệ" in line for line in matched)
    assert any("Ngày thứ X" in line for line in matched)
    # Generic noun 'khách hàng' alone must not match
    assert hints.rule_lines("Có bao nhiêu khách hàng?", rows) == []


# ---------------------------------------------------------------------------
# 4. ProofEngine: fast early-stop 2/2
# ---------------------------------------------------------------------------


def test_proof_engine_fast_early_stop_2_of_2(tmp_path):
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
    with _create_test_workspace(tmp_path) as ws:
        resp = pe.ask(ws, "Doanh thu ròng tháng này là bao nhiêu?", as_of_date="2026-01-31", mode="fast")

    assert resp.status == "answered"
    assert resp.answer == 95000
    assert resp.confidence == 1.0
    assert resp.llm_calls_used == 2
    assert len(eng.calls) == 1  # Wave 2 never called
    assert resp.winning_proof is not None
    assert resp.winning_proof.rows == [[95000]]
    assert any("Doanh thu ròng" in r for r in resp.applied_rules)
    assert json.loads(resp.to_json())["answer"] == 95000


# ---------------------------------------------------------------------------
# 5. ProofEngine: Wave 2 escalation & abstain on persistent split
# ---------------------------------------------------------------------------


def test_proof_engine_fast_escalates_wave2_and_abstains_on_tie(tmp_path):
    ans_a = (
        "TYPE: number\n```sql\n"
        'SELECT SUM("Thành tiền") FROM orders WHERE "Trạng thái" = \'Hoàn thành\'\n```'
    )
    ans_b = 'TYPE: number\n```sql\nSELECT SUM("Thành tiền") FROM orders\n```'
    ans_c = "TYPE: number\n```sql\nSELECT 60000\n```"
    ans_d = "TYPE: number\n```sql\nSELECT 35000\n```"

    # Case A: Wave 1 splits (95000 vs 120000), Wave 2 thinking resolves to 95000 (3/4 = 0.75)
    def _resolve_handler(idx, rec):
        if idx == 0:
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
                    llm.ChatChoice(text=f"<think>Loại đơn hủy</think>\n{ans_a}", content=ans_a, reasoning="Loại đơn hủy"),
                    llm.ChatChoice(text=f"<think>Xác nhận 95000</think>\n{ans_a}", content=ans_a, reasoning="Xác nhận 95000"),
                ]
            )
        ]

    eng_a = _ScriptedEngine(_resolve_handler)
    pe_a = proof_engine.ProofEngine(eng_a)
    with _create_test_workspace(tmp_path / "case_a") as ws:
        resp_a = pe_a.ask(ws, "Doanh thu ròng?", as_of_date="2026-01-31", mode="fast")

    assert resp_a.status == "answered"
    assert resp_a.answer == 95000
    assert resp_a.confidence == 0.75
    assert resp_a.llm_calls_used == 4
    assert len(resp_a.alternative_proofs) == 1
    assert resp_a.thinking in ("Loại đơn hủy", "Xác nhận 95000")

    # Case B: Persistent 4-way split -> abstain with competing alternative_proofs
    def _split_handler(idx, rec):
        if idx == 0:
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
                    llm.ChatChoice(text=ans_c, content=ans_c),
                    llm.ChatChoice(text=ans_d, content=ans_d),
                ]
            )
        ]

    eng_b = _ScriptedEngine(_split_handler)
    pe_b = proof_engine.ProofEngine(eng_b)
    with _create_test_workspace(tmp_path / "case_b") as ws:
        resp_b = pe_b.ask(ws, "Doanh thu?", as_of_date="2026-01-31", mode="fast")

    assert resp_b.status == "abstain"
    assert resp_b.answer is None
    assert resp_b.winning_proof is None
    assert len(resp_b.alternative_proofs) == 4


# ---------------------------------------------------------------------------
# 6. ProofEngine: Guard 1 hard caps (max_llm_calls, max_repairs, timeouts)
# ---------------------------------------------------------------------------


def test_proof_engine_guard1_hard_caps_llm_calls_repairs_and_timeouts(tmp_path):
    # Broken SQL with misspelled filter value -> repair prompt must receive suggestion
    bad_sql = (
        "TYPE: number\n```sql\n"
        'SELECT SUM("Thành tiền") FROM orders WHERE "Tên hàng" = \'Ca phe sua daa\'\n```'
    )
    eng = _ScriptedEngine(
        lambda idx, rec: [
            llm.ChatOutput(outputs=[llm.ChatChoice(text=bad_sql, content=bad_sql) for _ in range(rec["params"].n)])
            if idx == 0
            else llm.ChatOutput(outputs=[llm.ChatChoice(text=bad_sql, content=bad_sql)])
            for _ in range(len(rec["chats"]))
        ]
    )
    pe = proof_engine.ProofEngine(eng)
    with _create_test_workspace(tmp_path / "cap") as ws:
        resp = pe.ask(ws, "Doanh thu cà phê sữa đá?", as_of_date="2026-01-31", mode="fast")

    assert resp.llm_calls_used <= contracts.FAST_BUDGET.max_llm_calls
    assert resp.llm_calls_used == 6  # 2 wave1 + 2 repair (1 round) + 2 wave2
    repair_prompt = eng.calls[1]["chats"][0][-1]["content"]
    assert "Ca phe sua daa" in repair_prompt
    assert "Cà phê sữa đá" in repair_prompt

    # Immediate timeout on Wave 1 -> status == 'error' + LLM_TIMEOUT warning (no crash)
    def _timeout_all(idx, rec):
        raise llm.LLMTimeoutError("timed out")

    eng_to = _ScriptedEngine(_timeout_all)
    pe_to = proof_engine.ProofEngine(eng_to)
    with _create_test_workspace(tmp_path / "to1") as ws:
        resp_to = pe_to.ask(ws, "Doanh thu?", as_of_date="2026-01-31", mode="fast")

    assert resp_to.status == "error"
    assert resp_to.answer is None
    assert any(w.code == "LLM_TIMEOUT" for w in resp_to.trap_warnings)

    # Wave 1 succeeds (split), Wave 2 times out -> graceful fallback keeping Wave 1 result
    good_a = 'TYPE: number\n```sql\nSELECT SUM("Thành tiền") FROM orders WHERE "Trạng thái" = \'Hoàn thành\'\n```'
    good_b = 'TYPE: number\n```sql\nSELECT SUM("Thành tiền") FROM orders\n```'

    def _timeout_wave2(idx, rec):
        if idx == 0:
            return [
                llm.ChatOutput(
                    outputs=[
                        llm.ChatChoice(text=good_a, content=good_a),
                        llm.ChatChoice(text=good_b, content=good_b),
                    ]
                )
            ]
        raise llm.LLMTimeoutError("wave2 timed out")

    eng_w2to = _ScriptedEngine(_timeout_wave2)
    pe_w2to = proof_engine.ProofEngine(eng_w2to)
    with _create_test_workspace(tmp_path / "to2") as ws:
        resp_w2to = pe_w2to.ask(ws, "Doanh thu?", as_of_date="2026-01-31", mode="fast")

    assert resp_w2to.status == "answered"
    assert resp_w2to.llm_calls_used == 4
    assert any(w.code == "LLM_TIMEOUT" for w in resp_w2to.trap_warnings)


# ---------------------------------------------------------------------------
# 7. ProofEngine: SQL Playground (run_custom_sql)
# ---------------------------------------------------------------------------


def test_proof_engine_run_custom_sql_playground_and_sandbox(tmp_path):
    eng = _ScriptedEngine(lambda idx, rec: [])
    pe = proof_engine.ProofEngine(eng)
    with _create_test_workspace(tmp_path) as ws:
        ok = pe.run_custom_sql(
            ws,
            "SELECT \"Tên hàng\", \"Thành tiền\" FROM orders "
            "WHERE replace(strip_accents(lower(\"Tên hàng\")), 'đ', 'd') LIKE '%ca phe%' "
            "ORDER BY 2 DESC",
        )
        assert ok.error is None
        assert ok.columns == ["Tên hàng", "Thành tiền"]
        assert ok.total_rows_returned == 2
        assert ok.rows[0] == ["Cà phê sữa đá", 60000.0]

        miss = pe.run_custom_sql(ws, "SELECT * FROM orders WHERE \"Tên hàng\" = 'Ca phe sua daa'")
        assert miss.error is None
        assert miss.missing_filter_values == [{"value": "Ca phe sua daa", "suggestion": "Cà phê sữa đá"}]

        for bad in (
            "ATTACH ':memory:' AS m2",
            "COPY orders TO '/tmp/x.csv'",
            "LOAD httpfs",
            "PRAGMA database_list",
            "INSERT INTO orders VALUES ('X', NULL, 'Y', 1, 1, 'Hoàn thành', 99, 'a', '')",
            "SELECT * FROM read_csv('/etc/hosts')",
            "SELECT 1; DROP TABLE orders",
        ):
            blocked = pe.run_custom_sql(ws, bad)
            assert blocked.error is not None


# ---------------------------------------------------------------------------
# 8. Multi-turn standalone question rewrite & Guard 1 accounting
# ---------------------------------------------------------------------------


def test_proof_engine_followup_rewrite_and_guard1_budget(tmp_path):
    rewritten_q = "Có bao nhiêu đơn hàng có trạng thái 'Hủy'?"
    sql_reply = "TYPE: number\n```sql\nSELECT COUNT(*) FROM orders WHERE \"Trạng thái\" = 'Hủy'\n```"
    history = [
        {
            "question": "Có bao nhiêu đơn hàng có trạng thái Hoàn thành?",
            "response": {
                "status": "answered",
                "answer": 2,
                "winning_proof": {
                    "sql": "SELECT COUNT(*) FROM orders WHERE \"Trạng thái\" = 'Hoàn thành'"
                },
            },
        }
    ]

    def _handler(idx, rec):
        # Call 0: standalone rewrite
        if idx == 0:
            assert rec["params"].n == 1
            assert rec["params"].max_tokens == 256
            return [llm.ChatOutput(outputs=[llm.ChatChoice(text=rewritten_q, content=rewritten_q)])]
        # Call 1: Wave 1 receives the rewritten standalone question
        user_msg = rec["chats"][0][-1]["content"]
        assert rewritten_q in user_msg
        n = rec["params"].n
        return [
            llm.ChatOutput(
                outputs=[llm.ChatChoice(text=sql_reply, content=sql_reply) for _ in range(n)]
            )
        ]

    eng = _ScriptedEngine(_handler)
    pe = proof_engine.ProofEngine(eng)
    with _create_test_workspace(tmp_path / "mt1") as ws:
        # Follow-up question triggers 1 rewrite call + 2 wave1 calls = 3 total
        resp = pe.ask(
            ws,
            "Còn trạng thái Hủy thì sao?",
            as_of_date="2026-01-31",
            mode="fast",
            history=history,
        )

    assert resp.status == "answered"
    assert resp.answer == 1
    assert resp.question == "Còn trạng thái Hủy thì sao?"
    assert resp.resolved_question == rewritten_q
    assert resp.llm_calls_used == 3

    # Round-trip serialization preserves resolved_question
    rt = contracts.ProofResponse.from_dict(resp.to_dict())
    assert rt.resolved_question == rewritten_q
    assert contracts.ProofResponse.from_dict(
        {**resp.to_dict(), "resolved_question": None}
    ).resolved_question is None

    # Standalone question with history present -> 0 rewrite calls, resolved_question=None
    eng_std = _ScriptedEngine(
        lambda idx, rec: [
            llm.ChatOutput(
                outputs=[llm.ChatChoice(text=sql_reply, content=sql_reply) for _ in range(rec["params"].n)]
            )
        ]
    )
    pe_std = proof_engine.ProofEngine(eng_std)
    with _create_test_workspace(tmp_path / "mt2") as ws:
        resp_std = pe_std.ask(
            ws,
            "Có bao nhiêu đơn hàng có trạng thái Hủy trong tháng 1?",
            as_of_date="2026-01-31",
            mode="fast",
            history=history,
        )
    assert resp_std.resolved_question is None
    assert resp_std.llm_calls_used == 2
    assert len(eng_std.calls) == 1

    # Guard 1 max_llm_calls strictly caps rewrite + wave1 + wave2 + repair
    tight_budget = contracts.InferenceBudget(
        mode="fast",
        wave1_samples=2,
        wave2_samples=2,
        max_llm_calls=2,
        max_repairs=1,
        call_timeout_s=10.0,
        total_timeout_s=30.0,
    )
    eng_cap = _ScriptedEngine(_handler)
    pe_cap = proof_engine.ProofEngine(eng_cap)
    with _create_test_workspace(tmp_path / "mt3") as ws:
        resp_cap = pe_cap.ask(
            ws,
            "Còn trạng thái Hủy thì sao?",
            as_of_date="2026-01-31",
            budget=tight_budget,
            history=history,
        )
    assert resp_cap.resolved_question == rewritten_q
    assert resp_cap.llm_calls_used == 2  # 1 rewrite + 1 wave1 (capped at max_llm_calls=2)


def test_proof_engine_abstain_reasons_total_samples_and_case_insensitive_rewrite(tmp_path):
    # 1) Case-only rewrite diff -> resolved_question stays None
    history = [
        {
            "question": "Có bao nhiêu đơn hàng?",
            "response": {"status": "answered", "answer": 3, "winning_proof": {"sql": "SELECT COUNT(*) FROM orders"}},
        }
    ]
    sql_ok = "TYPE: number\n```sql\nSELECT COUNT(*) FROM orders WHERE \"Trạng thái\" = 'Hoàn thành'\n```"
    eng_case = _ScriptedEngine(
        lambda idx, rec: (
            [llm.ChatOutput(outputs=[llm.ChatChoice(text="Trong tháng 1?", content="Trong tháng 1?")])]
            if idx == 0
            else [llm.ChatOutput(outputs=[llm.ChatChoice(text=sql_ok, content=sql_ok) for _ in range(rec["params"].n)])]
        )
    )
    pe_case = proof_engine.ProofEngine(eng_case)
    with _create_test_workspace(tmp_path / "case1") as ws:
        r_case = pe_case.ask(ws, "trong tháng 1", as_of_date="2026-01-31", mode="fast", history=history)
    assert r_case.resolved_question is None
    assert r_case.total_samples == 2

    # 2) empty_result: all 4 samples agree on empty list []
    sql_empty = "TYPE: list\n```sql\nSELECT \"Mã đơn\" FROM orders WHERE \"Trạng thái\" = 'Không có'\n```"
    eng_empty = _ScriptedEngine(
        lambda idx, rec: [
            llm.ChatOutput(outputs=[llm.ChatChoice(text=sql_empty, content=sql_empty) for _ in range(rec["params"].n)])
        ]
    )
    pe_empty = proof_engine.ProofEngine(eng_empty)
    with _create_test_workspace(tmp_path / "ab_empty") as ws:
        r_empty = pe_empty.ask(ws, "Đơn không tồn tại?", as_of_date="2026-01-31", mode="fast")
    assert r_empty.status == "abstain"
    assert r_empty.abstain_reason == "empty_result"
    assert r_empty.total_samples == 4

    # 3) conflicting: 2 distinct non-empty answers with threshold=0.6 (2/4 < 0.6 -> abstain)
    sql_a = "TYPE: number\n```sql\nSELECT 1\n```"
    sql_b = "TYPE: number\n```sql\nSELECT 2\n```"
    eng_conf = _ScriptedEngine(
        lambda idx, rec: [
            llm.ChatOutput(
                outputs=[
                    llm.ChatChoice(text=sql_a if i % 2 == 0 else sql_b, content=sql_a if i % 2 == 0 else sql_b)
                    for i in range(rec["params"].n)
                ]
            )
        ]
    )
    pe_conf = proof_engine.ProofEngine(eng_conf, threshold=0.6)
    with _create_test_workspace(tmp_path / "ab_conf") as ws:
        r_conf = pe_conf.ask(ws, "Doanh thu?", as_of_date="2026-01-31", mode="fast")
    assert r_conf.status == "abstain"
    assert r_conf.abstain_reason == "conflicting"
    assert r_conf.total_samples == 4

    # 4) insufficient_samples: only 1 valid sample, other samples fail SQL
    sql_bad = "TYPE: number\n```sql\nSELECT nope FROM nope_table\n```"
    eng_insuf = _ScriptedEngine(
        lambda idx, rec: (
            [
                llm.ChatOutput(
                    outputs=[
                        llm.ChatChoice(text=sql_ok, content=sql_ok),
                        llm.ChatChoice(text=sql_bad, content=sql_bad),
                    ]
                )
            ]
            if idx == 0
            else [
                llm.ChatOutput(
                    outputs=[llm.ChatChoice(text=sql_bad, content=sql_bad) for _ in range(rec["params"].n)]
                )
            ]
        )
    )
    pe_insuf = proof_engine.ProofEngine(eng_insuf)
    with _create_test_workspace(tmp_path / "ab_insuf") as ws:
        r_insuf = pe_insuf.ask(ws, "Số đơn?", as_of_date="2026-01-31", mode="fast")
    assert r_insuf.status == "abstain"
    assert r_insuf.abstain_reason == "insufficient_samples"
    assert r_insuf.total_samples == 4
    assert r_insuf.vote_groups[0]["count"] == 1

    # Round-trip serialization preserves abstain_reason & total_samples
    rt = contracts.ProofResponse.from_dict(r_insuf.to_dict())
    assert rt.abstain_reason == "insufficient_samples"
    assert rt.total_samples == 4

    # 5) timeout: 1 valid sample then wave2 times out -> abstain_reason == "timeout"
    eng_to = _ScriptedEngine(
        lambda idx, rec: (
            [
                llm.ChatOutput(
                    outputs=[
                        llm.ChatChoice(text=sql_ok, content=sql_ok),
                        llm.ChatChoice(text=sql_bad, content=sql_bad),
                    ]
                )
            ]
            if idx == 0
            else (_ for _ in ()).throw(llm.LLMTimeoutError("timeout"))
        )
    )
    pe_to = proof_engine.ProofEngine(eng_to, threshold=0.6)
    tight_to = contracts.InferenceBudget(
        mode="fast",
        wave1_samples=2,
        wave2_samples=2,
        max_llm_calls=6,
        max_repairs=0,
        call_timeout_s=5.0,
        total_timeout_s=15.0,
    )
    with _create_test_workspace(tmp_path / "ab_to") as ws:
        r_to = pe_to.ask(ws, "Số đơn?", as_of_date="2026-01-31", budget=tight_to)
    assert r_to.status == "abstain"
    assert r_to.abstain_reason == "timeout"
    assert r_to.total_samples == 2
