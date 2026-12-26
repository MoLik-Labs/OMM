# OMM optional language setup

OMM can orchestrate work in different programming languages, but a project
manifest is not proof that its compiler, SDK, dependencies or harness work.
Optional toolchains must never be installed merely by opening a project, choosing
a mode or loading the UI. Installation is a separate user decision.

## Available now: offline setup inventory

From an OMM source checkout:

```sh
python3 scripts/omm_setup_plan.py --project /path/to/project
python3 scripts/omm_setup_plan.py --project /path/to/project --language rust --language swift
```

On Windows use the Python launcher/interpreter configured for your checkout.
The script uses only the standard library. It inspects root-level filenames,
not file contents, and returns JSON with schema version 1. It makes no network
requests, runs no subprocesses and writes no files. Run it separately for nested
projects. It is not yet integrated into the web Install screen.

Catalog: Python, JavaScript/TypeScript, Rust, Go, Java, .NET, Ruby, PHP,
C/C++ build-system hints and Swift. Detection is advisory and intentionally
incomplete: a CMake file is not proof of C++, and a Java executable is not proof
of a working JDK. PATH presence does not verify version or trust. Symlinked
manifests are excluded. Project contents and full PATH locations are not exported.

The output provides official installation instructions, not generated shell
commands. Users must inspect those instructions and choose what to install on
the machine that actually executes the harness. Browser, server and local
computer are different environments. OMM does not install any of these tools.

## Next integration gates — not implemented yet

1. Read-only setup inventory in the control plane, with explicit host scope.
2. A distinct Install action opening reviewed instructions; no auto-install
   during detection or mode selection.
3. Optional version verification with a reviewed executable allowlist and timeout,
   never project-defined commands inferred from untrusted files.
4. Any future managed installation requires a preview of source, version,
   destination, privilege, disk/network requirements and hooks, followed by
   explicit confirmation. No arbitrary install endpoint or silent elevation.
5. Validate success separately. User consent does not make an install safe or
   compatible. Include cancellation, failure recovery and uninstall guidance.

## Naming compatibility

Use OMM in new product UI and documentation. Preserve documented legacy wire
headers, environment/config names, storage keys and migration aliases until a
tested deprecation path exists. Keep upstream project names and license credits.
Do not replace protocol identifiers with marketing names by search-and-replace.

## Automation boundary

Automate discovery, planning and safe validation first. Do not automatically
install compilers, download local models, execute repository hooks, widen tool
permissions or switch paid providers. Local expanded budgets remain opt-in and
bounded by real context windows, RAM and disk capacity.
