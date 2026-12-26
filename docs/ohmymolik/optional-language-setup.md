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
projects. The separate read-only web setup center is available at `/admin/setup`.

Catalog: Python, JavaScript/TypeScript, Rust, Go, Java, .NET, Ruby, PHP,
C/C++ build-system hints and Swift. Detection is advisory and intentionally
incomplete: a CMake file is not proof of C++, and a Java executable is not proof
of a working JDK. PATH presence does not verify version or trust. Symlinked
manifests are excluded. Project contents and full PATH locations are not exported.

The output provides official installation instructions, not generated shell
commands. Users must inspect those instructions and choose what to install on
the machine that actually executes the harness. Browser, server and local
computer are different environments. OMM does not install any of these tools.

## Web setup center

Open **Optional Setup** from the OMM control header, or visit `/admin/setup`.
Click **Load instruction catalog**, choose a toolchain and acknowledge manual
installation to reveal its official documentation link. No external page is
opened until you click that link. Changing the language clears acknowledgment.

`GET /admin/api/setup/catalog` returns a versioned static catalog. It does not
accept a project path, inspect PATH, scan server files or verify versions.
It uses the existing admin credential boundary; deployments without configured
admin protection retain the existing compatibility behavior. Set the documented
admin token and trusted TLS ingress before exposing OMM publicly.

The frontend bounds catalog size and validates HTTPS documentation hosts. Notes
are rendered as text, never HTML. Loading failures leave links unavailable and
require a manual retry. Neither selections nor acknowledgment are persisted.
The application module is shared with the CLI rather than duplicating its
language definitions. CLI project detection remains local to that explicit CLI
invocation; the web catalog is not a remote filesystem probe.

## Next integration gates — not implemented yet

1. Optional version verification with a reviewed executable allowlist and timeout,
   never project-defined commands inferred from untrusted files.
2. Any future managed installation requires a preview of source, version,
   destination, privilege, disk/network requirements and hooks, followed by
   explicit confirmation. No arbitrary install endpoint or silent elevation.
3. Validate success separately. User consent does not make an install safe or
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
