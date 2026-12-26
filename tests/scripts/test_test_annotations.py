from pathlib import Path

from scripts.annotate_test_failures import annotations


def test_missing_report_is_not_a_new_failure(tmp_path: Path) -> None:
    assert annotations(tmp_path / "absent.xml") == []


def test_failures_are_bounded_and_workflow_commands_are_escaped(tmp_path: Path) -> None:
    path = tmp_path / "report.xml"
    path.write_text(
        '<testsuite><testcase classname="suite" name="case">'
        '<failure message="bad%&#10;::warning::untrusted">trace</failure>'
        '</testcase><testcase name="passed"/></testsuite>'
    )
    result = annotations(path)
    assert len(result) == 1
    assert result[0] == "::error::suite.case: bad%25%0A::warning::untrusted"


def test_at_most_eight_failure_annotations(tmp_path: Path) -> None:
    path = tmp_path / "report.xml"
    path.write_text(
        "<testsuite>"
        + '<testcase name="x"><error message="failure"/></testcase>' * 20
        + "</testsuite>"
    )
    assert len(annotations(path)) == 8
