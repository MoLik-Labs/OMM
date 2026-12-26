"""Public coding image must not fall back to legacy unguarded startup."""

import pytest

from oh_my_molik.runtime.container_entrypoint import validate_environment


def protected() -> dict[str, str]:
    return {
        "OMM_ADMIN_TOKEN": "a" * 40,
        "ANTHROPIC_AUTH_TOKEN": "b" * 40,
        "OMM_READ_TOKEN": "c" * 40,
        "PROXY_AUTH_ENABLED": "true",
        "HOST": "0.0.0.0",
        "PORT": "10000",
    }


def test_valid_generated_secrets_and_optional_read_only_role() -> None:
    environment = protected()
    validate_environment(environment)
    del environment["OMM_READ_TOKEN"]
    validate_environment(environment)


@pytest.mark.parametrize(
    "key", ("OMM_ADMIN_TOKEN", "ANTHROPIC_AUTH_TOKEN", "PROXY_AUTH_ENABLED")
)
def test_missing_protection_cannot_start(key: str) -> None:
    environment = protected()
    del environment[key]
    with pytest.raises(ValueError):
        validate_environment(environment)


@pytest.mark.parametrize(
    "key,value",
    [
        ("OMM_ADMIN_TOKEN", "short"),
        ("ANTHROPIC_AUTH_TOKEN", "freecc"),
        ("OMM_READ_TOKEN", ""),
        ("OMM_ADMIN_TOKEN", "secret\r\nInjected-Header: value"),
        ("PROXY_AUTH_ENABLED", "false"),
        ("HOST", "127.0.0.1"),
        ("PORT", "0"),
        ("PORT", "65536"),
        ("PORT", "not-a-port"),
    ],
)
def test_unsafe_configuration_is_rejected_without_echoing_its_value(
    key: str, value: str
) -> None:
    environment = protected()
    environment[key] = value
    with pytest.raises(ValueError) as error:
        validate_environment(environment)
    assert "Injected-Header" not in str(error.value)
    assert "freecc" not in str(error.value)


@pytest.mark.parametrize(
    "first,second",
    [
        ("OMM_ADMIN_TOKEN", "ANTHROPIC_AUTH_TOKEN"),
        ("OMM_ADMIN_TOKEN", "OMM_READ_TOKEN"),
        ("ANTHROPIC_AUTH_TOKEN", "OMM_READ_TOKEN"),
    ],
)
def test_credentials_for_different_roles_cannot_be_reused(
    first: str, second: str
) -> None:
    environment = protected()
    environment[second] = environment[first]
    with pytest.raises(ValueError, match="distinct"):
        validate_environment(environment)
