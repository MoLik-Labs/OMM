"""Offline, read-only language setup inventory. Never installs or executes tools."""

import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import TypedDict


class SetupEntry(TypedDict):
    id: str
    install_url: str
    note: str
    executable: str
    evidence: list[str]
    selection: str
    executable_on_path: bool
    version_verified: bool
    action: str


class CatalogEntry(TypedDict):
    id: str
    executable: str
    install_url: str
    note: str


class SetupCatalog(TypedDict):
    schema_version: int
    product: str
    policy: str
    automatic_install: bool
    host_scope: str
    languages: list[CatalogEntry]


class SetupPlan(TypedDict):
    schema_version: int
    product: str
    policy: str
    automatic_install: bool
    scope: str
    languages: list[SetupEntry]


@dataclass(frozen=True)
class Language:
    id: str
    manifests: tuple[str, ...]
    executable: str
    install_url: str
    note: str


LANGUAGES = (
    Language(
        "python",
        ("pyproject.toml", "requirements.txt", "Pipfile"),
        "python3",
        "https://www.python.org/downloads/",
        "Respect the project's required Python version and use an isolated environment.",
    ),
    Language(
        "javascript-typescript",
        ("package.json",),
        "node",
        "https://nodejs.org/en/download",
        "Select the package manager from the project lockfile; dependency installs may run lifecycle scripts.",
    ),
    Language(
        "rust",
        ("Cargo.toml",),
        "cargo",
        "https://www.rust-lang.org/tools/install",
        "Review build scripts and native dependencies before building.",
    ),
    Language(
        "go",
        ("go.mod",),
        "go",
        "https://go.dev/doc/install",
        "Respect the module's Go version; builds can download modules.",
    ),
    Language(
        "java",
        ("pom.xml", "build.gradle", "build.gradle.kts"),
        "java",
        "https://dev.java/learn/getting-started/",
        "A runtime on PATH does not prove the required JDK or build tool is installed.",
    ),
    Language(
        "dotnet",
        ("global.json", "*.csproj", "*.fsproj", "*.sln"),
        "dotnet",
        "https://dotnet.microsoft.com/download",
        "Select the SDK required by the project, not only a runtime.",
    ),
    Language(
        "ruby",
        ("Gemfile",),
        "ruby",
        "https://www.ruby-lang.org/en/documentation/installation/",
        "Use a project environment; review native gem extensions.",
    ),
    Language(
        "php",
        ("composer.json",),
        "php",
        "https://www.php.net/manual/en/install.php",
        "Composer and required PHP extensions need separate verification.",
    ),
    Language(
        "ccpp",
        ("CMakeLists.txt", "meson.build"),
        "cmake",
        "https://cmake.org/download/",
        "CMake detection does not prove a compiler, SDK or native libraries are available.",
    ),
    Language(
        "swift",
        ("Package.swift",),
        "swift",
        "https://www.swift.org/install/",
        "Apple platform builds require the relevant Apple SDK and host.",
    ),
)


def setup_plan(root: Path, selected: tuple[str, ...] = ()) -> SetupPlan:
    """Inspect root-level filenames only; never read or evaluate project content."""
    root = root.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Project path must be a directory.")
    unknown = set(selected) - {item.id for item in LANGUAGES}
    if unknown:
        raise ValueError("Unknown language selection.")
    entries = []
    for language in LANGUAGES:
        evidence = sorted(
            {
                path.name
                for pattern in language.manifests
                for path in root.glob(pattern)
                if not path.is_symlink() and path.is_file()
            }
        )
        if not evidence and language.id not in selected:
            continue
        # PATH presence is advisory, never an invitation to execute the binary.
        executable = language.executable
        if language.id == "python" and shutil.which(executable) is None:
            executable = "python"
        entry: SetupEntry = {
            "id": language.id,
            "install_url": language.install_url,
            "note": language.note,
            "executable": executable,
            "evidence": evidence,
            "selection": "explicit" if language.id in selected else "detected",
            "executable_on_path": shutil.which(executable) is not None,
            "version_verified": False,
            "action": "Open official installation instructions and install manually if needed.",
        }
        entries.append(entry)
    return {
        "schema_version": 1,
        "product": "OMM",
        "policy": "manual-install-only",
        "automatic_install": False,
        "scope": "Project root only; rerun for nested projects. No commands or project hooks executed.",
        "languages": entries,
    }


def setup_catalog() -> SetupCatalog:
    """Static instructions only. Safe for admin UI: no filesystem or PATH probes."""
    return {
        "schema_version": 1,
        "product": "OMM",
        "policy": "manual-install-only",
        "automatic_install": False,
        "host_scope": "Instructions only; no browser, server or local toolchain was inspected.",
        "languages": [
            {
                "id": item.id,
                "executable": item.executable,
                "install_url": item.install_url,
                "note": item.note,
            }
            for item in LANGUAGES
        ],
    }
