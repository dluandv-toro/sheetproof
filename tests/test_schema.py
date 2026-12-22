"""Unit tests for schema profiling and intelligent pruning (solving dev_006 context overflow)."""
from src.schema import compact_schema_text, is_system_or_empty_table, table_priority_score


def test_system_and_empty_table_filter():
    assert is_system_or_empty_table({"name": "sqlite_sequence", "rows": 1, "columns": []}) is True
    assert is_system_or_empty_table({"name": "tmp_orders", "rows": 10, "columns": [("id", "INT")]}) is True
    assert is_system_or_empty_table({"name": "don_hang", "rows": 100, "columns": [("id", "INT")]}) is False


def test_table_priority_score():
    score_orders = table_priority_score({"name": "don_hang", "rows": 5000})
    score_lookup = table_priority_score({"name": "chi_nhanh", "rows": 2})
    assert score_orders > score_lookup


def test_compact_schema_text_limits_length():
    # Simulate a database with 18 tables similar to dev_006
    tables = []
    for i in range(18):
        cols = [(f"col_{j}", "VARCHAR", 50, [f"sample_value_{j}_{k}" for k in range(25)]) for j in range(12)]
        tables.append({"name": f"table_{i}", "rows": 1000 + i * 50, "source": "test.db", "columns": cols})

    meta = {"tables": tables}
    text = compact_schema_text(meta, max_chars=12000, max_distinct=5)
    assert len(text) <= 12000
    assert "TABLE \"table_0\"" in text


def test_compact_schema_strictly_enforces_budget_on_massive_schema():
    # 50 tables with 20 columns each would easily exceed 30,000 chars if not hard capped
    tables = []
    for i in range(50):
        cols = [(f"very_long_column_name_number_{j}", "VARCHAR", 100, [f"sample_value_{j}_{k}" for k in range(10)]) for j in range(20)]
        tables.append({"name": f"massive_table_{i}", "rows": 1000 + i * 50, "source": "test.db", "columns": cols})

    meta = {"tables": tables}
    text = compact_schema_text(meta, max_chars=4000, max_distinct=5)
    assert len(text) <= 4000
    assert "omitted to fit prompt budget" in text

