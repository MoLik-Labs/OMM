#![forbid(unsafe_code)]

use oh_my_molik::chat;
use oh_my_molik::theme::{find, THEMES};
use oh_my_molik::workspace::Workspace;
use oh_my_molik::{Access, Action, Limits, Session, Tool};
use std::io::{self, Read};
use std::path::Path;

fn help() {
    println!("Oh My Molik — experimental coding agent\n\nUsage:\n  oh-my-molik run --endpoint URL --model MODEL --workspace DIR [--max-turns N] [--allow-edit | --ask-edit] [--allow-unsafe-execution] [--prompt-stdin | PROMPT]\n  oh-my-molik mcp serve --workspace DIR\n  oh-my-molik theme list\n  oh-my-molik theme show NAME\n  oh-my-molik [--help | --version]\n\nOptional bearer token: OMM_API_KEY environment variable.\nUses system curl for bounded, non-streaming Chat Completions.\nWorkspace checks are best-effort and are not a sandbox.\nWithout --allow-edit or --ask-edit the tools are read-only. With either\nflag the model may propose edit_file, each call is approved for this run\nonly, and the edit applies only when old_text occurs exactly once and the\nfile's current SHA-256 matches expected_sha256. --allow-edit approves every\ncall up front; --ask-edit prints the preview and reads one decision from\nstdin, denying anything that is not an explicit y or yes; it covers\nrun_command too. --ask-edit cannot read approvals after --prompt-stdin, so\ngive the prompt as an argument.\n--allow-unsafe-execution additionally advertises run_command (Unix only):\nthe program starts without a shell, with an empty environment, a\nworkspace-relative cwd, captured output capped per stream, POSIX resource\ncaps (120 s CPU, 128 MiB per written file, 512 open files, plus a 1 GiB\naddress space cap on Linux) and a hard timeout that ends the process\ngroup.\nNetwork and filesystem isolation are not implemented, so treat it as\nunsafe; platforms without support refuse.\nThe MCP server always stays read-only.");
}

fn clean_terminal(text: &str) -> String {
    text.chars()
        .map(|ch| {
            if ch == '\n' || ch == '\t' || !ch.is_control() {
                ch
            } else {
                '�'
            }
        })
        .collect()
}

fn run(args: &[String]) -> Result<(), String> {
    let (mut endpoint, mut model, mut workspace) = (None, None, None);
    let mut max_turns = 8usize;
    let (mut prompt, mut stdin) = (None, false);
    let (mut allow_edit, mut ask_edit) = (false, false);
    let mut unsafe_exec = false;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--prompt-stdin" => {
                if stdin {
                    return Err("duplicate --prompt-stdin".into());
                }
                stdin = true;
            }
            "--allow-edit" => {
                if allow_edit {
                    return Err("duplicate --allow-edit".into());
                }
                allow_edit = true;
            }
            "--ask-edit" => {
                if ask_edit {
                    return Err("duplicate --ask-edit".into());
                }
                ask_edit = true;
            }
            "--allow-unsafe-execution" => {
                if unsafe_exec {
                    return Err("duplicate --allow-unsafe-execution".into());
                }
                unsafe_exec = true;
            }
            "--endpoint" | "--model" | "--workspace" | "--max-turns" => {
                let value = args.get(i + 1).ok_or("missing option value")?.clone();
                match args[i].as_str() {
                    "--endpoint" => {
                        if endpoint.replace(value).is_some() {
                            return Err("duplicate endpoint".into());
                        }
                    }
                    "--model" => {
                        if model.replace(value).is_some() {
                            return Err("duplicate model".into());
                        }
                    }
                    "--workspace" => {
                        if workspace.replace(value).is_some() {
                            return Err("duplicate workspace".into());
                        }
                    }
                    _ => {
                        max_turns = value.parse().map_err(|_| "invalid max turns")?;
                    }
                }
                i += 1;
            }
            arg if arg.starts_with('-') => return Err("unknown option".into()),
            arg => {
                if prompt.replace(arg.to_owned()).is_some() {
                    return Err("provide exactly one prompt argument or use --prompt-stdin".into());
                }
            }
        }
        i += 1;
    }
    let endpoint = endpoint.ok_or("--endpoint is required")?;
    let model = model.ok_or("--model is required")?;
    let workspace = workspace.ok_or("--workspace is required")?;
    chat::validate_endpoint(&endpoint).map_err(str::to_owned)?;
    if !(1..=32).contains(&max_turns) {
        return Err("max turns must be between 1 and 32".into());
    }
    if stdin && prompt.is_some() {
        return Err("do not combine prompt argument and --prompt-stdin".into());
    }
    if allow_edit && ask_edit {
        return Err("--allow-edit and --ask-edit are mutually exclusive".into());
    }
    if ask_edit && stdin {
        return Err(
            "--ask-edit reads approvals from stdin; do not combine it with --prompt-stdin".into(),
        );
    }
    if stdin {
        let mut bytes = Vec::new();
        io::stdin()
            .take(65537)
            .read_to_end(&mut bytes)
            .map_err(|_| "cannot read prompt")?;
        if bytes.len() > 65536 {
            return Err("prompt exceeds size limit".into());
        }
        prompt = Some(String::from_utf8(bytes).map_err(|_| "prompt must be UTF-8")?);
    }
    let prompt = prompt.ok_or("prompt is required")?;
    let editing = allow_edit || ask_edit;
    let workspace = Workspace::new(Path::new(&workspace))
        .map_err(str::to_owned)?
        .allow_editing_if(editing)
        .allow_executing_if(unsafe_exec);
    let mut session = Session::new(
        prompt,
        {
            let mut tools = vec![
                Tool {
                    name: "read_file".into(),
                    access: Access::ReadOnly,
                },
                Tool {
                    name: "list_files".into(),
                    access: Access::ReadOnly,
                },
                Tool {
                    name: "read_file_range".into(),
                    access: Access::ReadOnly,
                },
                Tool {
                    name: "read_file_chunk".into(),
                    access: Access::ReadOnly,
                },
                Tool {
                    name: "search_files".into(),
                    access: Access::ReadOnly,
                },
            ];
            if editing {
                tools.push(Tool {
                    name: "edit_file".into(),
                    access: Access::Mutating,
                });
            }
            if unsafe_exec {
                tools.push(Tool {
                    name: "run_command".into(),
                    access: Access::Mutating,
                });
            }
            tools
        },
        Limits {
            max_turns,
            ..Limits::default()
        },
    )
    .map_err(|e| e.to_string())?;
    let key = match std::env::var("OMM_API_KEY") {
        Ok(key) => key,
        Err(std::env::VarError::NotPresent) => String::new(),
        Err(std::env::VarError::NotUnicode(_)) => {
            return Err("OMM_API_KEY must be valid UTF-8".into())
        }
    };
    if endpoint.starts_with("http://") {
        eprintln!("Warning: HTTP does not encrypt prompts, files or the API key. Prefer HTTPS or a protected tunnel.");
    }
    if unsafe_exec {
        eprintln!(
            "Warning: run_command has no network or filesystem isolation yet. It runs any program without a shell, with an empty environment, inside the workspace."
        );
    }
    loop {
        match session.action() {
            Action::AskModel => {
                let reply = chat::complete(
                    &endpoint,
                    &model,
                    &key,
                    session.messages(),
                    editing,
                    unsafe_exec,
                )?;
                session.accept(reply).map_err(|e| e.to_string())?;
            }
            Action::RequestApproval(call) => {
                // Non-interactive consent: --allow-edit approved every mutating
                // call for this run at startup. With --ask-edit the human
                // decides after seeing the preview. Either way show exactly
                // what is being approved so the terminal keeps an evidence
                // trail.
                if call.name == "edit_file" {
                    match workspace.preview_edit(&call.arguments) {
                        Ok(preview) => eprintln!("{preview}"),
                        Err(reason) => {
                            eprintln!("edit preview: the edit would fail now: {reason}");
                        }
                    }
                }
                if call.name == "run_command" {
                    if let Ok(args) = serde_json::from_str::<serde_json::Value>(&call.arguments) {
                        eprintln!(
                            "exec preview argv={} cwd={} timeout={} ms env=empty",
                            args["argv"], args["cwd"], args["timeout_ms"]
                        );
                        eprintln!(
                            "exec preview caps: cpu=120s file_size=128MiB open_files=512 (address_space=1GiB on linux); network isolated (namespaces on linux, seatbelt on macos)"
                        );
                    }
                }
                let approved = if ask_edit {
                    ask_for_decision()
                } else {
                    let consent = if call.name == "run_command" {
                        "--allow-unsafe-execution was set"
                    } else {
                        "--allow-edit was set"
                    };
                    eprintln!(
                        "Approving {} ({} bytes of arguments) for this run because {}.",
                        call.name,
                        call.arguments.len(),
                        consent
                    );
                    true
                };
                session
                    .decide(&call.id, approved)
                    .map_err(|e| e.to_string())?;
            }
            Action::Execute(call) => {
                let call = session
                    .begin_execution(&call.id)
                    .map_err(|e| e.to_string())?;
                let result = workspace.call(&call.name, &call.arguments);
                session
                    .record_result(&call.id, result)
                    .map_err(|e| e.to_string())?;
            }
            Action::Finished(text) => {
                println!("{}", clean_terminal(&text));
                return Ok(());
            }
            _ => return Err("unexpected session state".into()),
        }
    }
}

/// Reads one interactive decision from stdin for a proposed mutating call.
/// Anything other than an explicit `y` or `yes` — including end of input or
/// a read error — is a denial, so a closed terminal can never silently
/// approve an edit.
fn ask_for_decision() -> bool {
    eprint!("Approve this call? [y/N] ");
    let mut line = String::new();
    match io::stdin().read_line(&mut line) {
        Ok(_) => {
            let answer = line.trim().to_ascii_lowercase();
            if answer == "y" || answer == "yes" {
                eprintln!("Approved; the call will run now.");
                true
            } else {
                eprintln!("Denied; the model is told the call was denied.");
                false
            }
        }
        Err(_) => {
            eprintln!("Denied; the approval could not be read.");
            false
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    match words.as_slice() {
        [] | ["--help" | "-h"] => help(),
        ["--version" | "-V"] => println!(
            "oh-my-molik {} (experimental, read-only unless an opt-in flag is set)",
            env!("CARGO_PKG_VERSION")
        ),
        ["theme", "list"] => {
            for theme in THEMES {
                println!("{}", theme.name);
            }
        }
        ["theme", "show", name] => {
            let Some(t) = find(name) else {
                eprintln!("Unknown theme. Run oh-my-molik theme list.");
                std::process::exit(2);
            };
            println!("{}\nbackground  {}\nsurface     {}\ntext        {}\nmuted       {}\naccent      {}\nsuccess     {}\nwarning     {}\nerror       {}", t.name, t.background, t.surface, t.text, t.muted, t.accent, t.success, t.warning, t.error);
        }
        ["mcp", "serve", "--workspace", root] => {
            let result = Workspace::new(Path::new(root))
                .map_err(str::to_owned)
                .and_then(|workspace| oh_my_molik::mcp::serve_stdio(&workspace));
            if let Err(error) = result {
                eprintln!("oh-my-molik: {}", clean_terminal(&error));
                std::process::exit(1);
            }
        }
        ["run", ..] => {
            if let Err(error) = run(&args[1..]) {
                eprintln!("oh-my-molik: {}", clean_terminal(&error));
                std::process::exit(1);
            }
        }
        _ => {
            eprintln!("Unknown arguments. Run oh-my-molik --help.");
            std::process::exit(2);
        }
    }
}
