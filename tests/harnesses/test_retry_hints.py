"""Deadline-to-wire hints without runtime/provider imports."""

import math

import pytest

from oh_my_molik.application.retry_hints import retry_after_value


def test_deadline_is_rounded_up_without_shortening_cooldown() -> None:
    assert retry_after_value(100.01, now=100) == "1"
    assert retry_after_value(3700, now=100) == "3600"
    assert retry_after_value(86500, now=100) == "86400"
    assert retry_after_value(100, now=100) is None
    assert retry_after_value(99, now=100) is None


@pytest.mark.parametrize("deadline", [None, math.inf, -math.inf, math.nan, 1e100])
def test_unknown_invalid_or_unrepresentable_deadline_has_no_invented_hint(
    deadline: float | None,
) -> None:
    assert retry_after_value(deadline, now=100) is None
