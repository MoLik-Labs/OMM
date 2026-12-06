"""Engine schema upgrade preserves the full Code foreign-key graph."""

import sqlite3

import pytest

from oh_my_molik.runtime.sqlite_migrations import MIGRATIONS


def snapshot(connection: sqlite3.Connection, table: str) -> list[tuple[object, ...]]:
    rows: list[sqlite3.Row] = connection.execute(f"SELECT * FROM {table}").fetchall()
    return [tuple(row) for row in rows]


def test_engine_upgrade_preserves_history_and_accepts_hermes() -> None:
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    for _, upgrade in MIGRATIONS[:5]:
        upgrade(connection)
    connection.execute("""INSERT INTO code_sessions
        (id,cwd,model,harness,title,title_search,cwd_search,auto_title,
         native_may_have_input,revision,status,created_at,updated_at)
        VALUES ('s','/tmp','model','codex','Title','title','/tmp',1,0,1,'ready',1,1)""")
    connection.execute("""INSERT INTO code_runs
        (session_id,id,ordinal,text,model,status,submission_started,stop_requested,error_details,created_at)
        VALUES ('s','r',1,'Hi','model','completed',1,0,'{}',1)""")
    connection.execute("""INSERT INTO code_items
        (session_id,id,run_id,sequence,kind,title,text,detail,complete,raw)
        VALUES ('s','i','r',1,'message','Title','answer','',1,'{}')""")
    connection.execute("""INSERT INTO code_prompts
        (session_id,id,generation,request_id,kind,form,raw,status)
        VALUES ('s','i','g','request','approval','{}','{}','pending')""")
    before = {
        table: snapshot(connection, table)
        for table in ("code_sessions", "code_runs", "code_items", "code_prompts")
    }
    assert len(MIGRATIONS) >= 6
    connection.execute("SAVEPOINT before_engine")
    MIGRATIONS[5][1](connection)
    for table, rows in before.items():
        assert snapshot(connection, table) == rows
    connection.execute("ROLLBACK TO before_engine")
    with pytest.raises(sqlite3.IntegrityError):
        connection.execute("UPDATE code_sessions SET harness='hermes' WHERE id='s'")
    for table, rows in before.items():
        assert snapshot(connection, table) == rows
    MIGRATIONS[5][1](connection)
    # A broadened historical import can legitimately need no CHECK rewrite.
    MIGRATIONS[5][1](connection)
    connection.execute("UPDATE code_sessions SET harness='hermes' WHERE id='s'")
    assert list(connection.execute("PRAGMA foreign_key_check")) == []
    connection.execute("DELETE FROM code_sessions WHERE id='s'")
    assert connection.execute("SELECT count(*) FROM code_items").fetchone()[0] == 0
    connection.close()
