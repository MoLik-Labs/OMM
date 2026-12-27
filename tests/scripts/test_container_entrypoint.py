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


def test_friendly_api_token_needs_no_anthropic_credential() -> None:
    environment = protected()
    environment["OMM_API_TOKEN"] = environment.pop("ANTHROPIC_AUTH_TOKEN")
    validate_environment(environment)


def test_alias_conflict_is_rejected_without_printing_either_token() -> None:
    environment = protected()
    environment["OMM_API_TOKEN"] = "d" * 40
    with pytest.raises(ValueError, match="disagree") as error:
        validate_environment(environment)
    assert environment["OMM_API_TOKEN"] not in str(error.value)
    assert environment["ANTHROPIC_AUTH_TOKEN"] not in str(error.value)


@pytest.mark.parametrize("token", ["", "short", "a" * 40, "c" * 40])
def test_alias_does_not_weaken_validation_or_role_separation(token: str) -> None:
    environment = protected()
    environment.pop("ANTHROPIC_AUTH_TOKEN")
    environment["OMM_API_TOKEN"] = token
    with pytest.raises(ValueError):
        validate_environment(environment)


def test_matching_aliases_are_compatible() -> None:
    environment = protected()
    environment["OMM_API_TOKEN"] = environment["ANTHROPIC_AUTH_TOKEN"]
    validate_environment(environment)


def test_container_translates_alias_before_server_exec(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from oh_my_molik.runtime import container_entrypoint

    environment = protected()
    environment["OMM_API_TOKEN"] = environment.pop("ANTHROPIC_AUTH_TOKEN")
    for key in (*environment, "ANTHROPIC_AUTH_TOKEN"):
        monkeypatch.delenv(key, raising=False)
    for key, value in environment.items():
        monkeypatch.setenv(key, value)

    def capture_exec(file: str, args: list[str]) -> None:
        assert file == "fcc-server"
        assert args == ["fcc-server"]
        assert (
            container_entrypoint.os.environ["ANTHROPIC_AUTH_TOKEN"]
            == environment["OMM_API_TOKEN"]
        )
        raise RuntimeError("exec captured")

    monkeypatch.setattr(container_entrypoint.os, "execvp", capture_exec)
    with pytest.raises(RuntimeError, match="exec captured"):
        container_entrypoint.main()


@pytest.mark.parametrize(
    "key",
    ["OMM_ADMIN_TOKEN", "ANTHROPIC_AUTH_TOKEN", "OMM_API_TOKEN", "OMM_READ_TOKEN"],
)
@pytest.mark.parametrize(
    "value",
    [
        "short",
        "x" * 257,
        "x" * 31,
        "x" * 32 + "=",
        '"' + "x" * 40 + '"',
        "x" * 40 + "\n",
        "x" * 40 + " ",
        "é" * 40,
    ],
)
def test_invalid_token_error_names_only_the_setting_not_the_secret(
    key: str, value: str
) -> None:
    environment = protected()
    if key == "OMM_API_TOKEN":
        environment.pop("ANTHROPIC_AUTH_TOKEN")
    environment[key] = value
    with pytest.raises(ValueError) as error:
        validate_environment(environment)
    assert key in str(error.value)
    assert value not in str(error.value)


def test_blank_optional_token_tells_operator_to_remove_the_variable() -> None:
    environment = protected()
    environment["OMM_READ_TOKEN"] = ""
    with pytest.raises(ValueError) as error:
        validate_environment(environment)
    assert "OMM_READ_TOKEN" in str(error.value)
    assert "remove" in str(error.value).lower()


@pytest.mark.parametrize("size", [32, 256])
def test_supported_format_boundaries_remain_valid(size: int) -> None:
    environment = protected()
    environment["OMM_ADMIN_TOKEN"] = "x" * size
    validate_environment(environment)
