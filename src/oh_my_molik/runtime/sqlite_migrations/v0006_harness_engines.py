"""Allow Hermes while preserving the Code history graph and all indexes.

SQLite cannot alter CHECK constraints. Copy the four related tables inside the
migration runner's transaction, drop child-first and restore parent-first. Do
not toggle foreign_keys inside a transaction or use writable_schema.
"""

import sqlite3

_TABLES = ("code_sessions", "code_runs", "code_items", "code_prompts")


def upgrade(connection: sqlite3.Connection) -> None:
    definitions: dict[str, str] = {}
    indexes: list[str] = []
    for table in _TABLES:
        row: sqlite3.Row | None = connection.execute(
            "SELECT sql FROM sqlite_schema WHERE type='table' AND name=?", (table,)
        ).fetchone()
        if row is None or not isinstance(row[0], str):
            raise sqlite3.DatabaseError("Missing Code table during engine migration")
        definitions[table] = row[0]
        index_rows: list[sqlite3.Row] = connection.execute(
            "SELECT sql FROM sqlite_schema WHERE type='index' AND tbl_name=? AND sql IS NOT NULL",
            (table,),
        ).fetchall()
        for index in index_rows:
            if not isinstance(index[0], str):
                raise sqlite3.DatabaseError(
                    "Invalid Code index during engine migration"
                )
            indexes.append(index[0])
    original = definitions["code_sessions"]
    replacement = original.replace(
        "CHECK(harness = 'codex')", "CHECK(harness IN ('codex','hermes'))"
    )
    if replacement == original and "CHECK(harness IN ('codex','hermes'))" in original:
        # Some supported historical fixtures/imports retain the newer CHECK
        # while downgrading the version/columns. No rebuild is needed there.
        return
    if replacement == original:
        raise sqlite3.DatabaseError(
            "Unrecognized harness constraint; saved data was preserved"
        )
    definitions["code_sessions"] = replacement
    for table in _TABLES:
        connection.execute(
            f"CREATE TEMP TABLE omm_engine_backup_{table} AS SELECT * FROM {table}"
        )
    for table in reversed(_TABLES):
        connection.execute(f"DROP TABLE {table}")
    for table in _TABLES:
        connection.execute(definitions[table])
        connection.execute(
            f"INSERT INTO {table} SELECT * FROM omm_engine_backup_{table}"
        )
        connection.execute(f"DROP TABLE omm_engine_backup_{table}")
    for statement in indexes:
        connection.execute(statement)
    if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise sqlite3.DatabaseError("Engine migration failed foreign-key validation")
