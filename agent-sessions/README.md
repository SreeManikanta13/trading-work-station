# Agent session exports

This directory holds the **original, unedited exports** of the AI-agent (Claude Code) sessions
used to build this project. Only real exported transcripts belong here. No summaries,
reconstructions or rewritten conversations.

> Status: **no transcripts added yet.** The files listed under [Expected files](#expected-files)
> still need to be exported and placed here.

## Which sessions produced which phases

Every commit made by Claude Code ends with a `Claude-Session:` trailer that links it to the session
that produced it. Using that trailer, all development work so far, Phases 0–4 including both
Copilot review-fix rounds, comes from **one** Claude Code session:

**`https://claude.ai/code/session_014z52T44LmfMHHEknUsSALA`**

| Phase | Branch | Commits (with that session trailer) | PR |
| --- | --- | --- | --- |
| 0: Project setup | `claude/phase-0-project-setup` (initially `claude/vigilant-brown-0eq5f5`) | `3e3722b`, `5479b44`, `1b6b457` | merged directly into `main` |
| 1: Workstation UI | `claude/phase-1-workstation-ui` | `a6d32d7` | merged directly into `main` |
| 2: Binance market data | `claude/phase-2-binance-market-data` | `a2b8db6` | #1 (review PR #2, closed) |
| 3: Live panels and status indicators | `claude/phase-3-live-panels` | `1e18bbd`, `9a05bb2` (Copilot review fixes) | #3 |
| Phase 2 review fixes | `claude/phase-2-review-fixes` | `a267a20` | #4 |
| 4: Performance and reliability | `claude/phase-4-performance` | `4f2e361`, `36e112b` | #5 |

To check this yourself, or to find the session for any later commit:

```bash
git log --all --format='%h %ad %s%n   %(trailers:key=Claude-Session,valueonly)' --date=short
```

Commits without a trailer are merge commits made by GitHub, or merges between branches; they
don't belong to a separate session. If you used other Claude Code sessions for this project
that did not commit (for example, questions or reviews), they will not show up in `git log`;
find them in your session list (below).

## How to locate your transcripts

**Cloud sessions (claude.ai/code, the web or mobile app).**
These sessions are listed in your Claude Code session history at <https://claude.ai/code>.
Open the session above from the list, or go to its URL directly, and use the export option your
client offers. The available export options depend on your client version, so check its
current documentation if you can't find one.

**Local Claude Code CLI sessions.** The CLI stores one JSON Lines file per session:

```
~/.claude/projects/<project path with "/" replaced by "-">/<session-id>.jsonl
```

For this repository checked out at `/home/user/trading-work-station`, the folder is
`~/.claude/projects/-home-user-trading-work-station/`. On your own machine, the folder name
follows your checkout path. The most recently modified file is usually the latest session. Inside
a running CLI session, the `/export` command writes the current conversation to a file.

**The cloud container for the session above** also contains a raw transcript at
`~/.claude/projects/-home-user-trading-work-station/032cb5ea-63d5-5a6d-8649-66e6e93470fe.jsonl`
(about 13 MB, still growing). The local ID in that filename is not the claude.ai session ID, so the
file name alone doesn't prove which session it belongs to. It is the only transcript in that
container, and it was last modified while this session was running. The container is temporary:
that file disappears when the session's container is reclaimed.

## Expected files

Name each export after its session ID, so it can be matched to the trailers in `git log`:

| File | Contents |
| --- | --- |
| `session_014z52T44LmfMHHEknUsSALA.jsonl` (or `.md` / `.txt`, depending on the export format) | The full Phases 0–4 session listed above, as exported |
| `session_<id>.<ext>` | One file per additional session, if any |

If an export comes in a different format (Markdown, plain text, JSON), keep the original format and
extension. Don't convert or reformat it. If you export the same session in more than one format,
keep both (e.g. `session_<id>.jsonl` and `session_<id>.md`).

## Before committing an export

1. **Review it for secrets and personal data.** Transcripts contain everything the agent saw: system
   context, tool output, file contents, URLs and identifiers such as your account email. Remove or
   redact anything you don't want in the repository. If you redact, note it in the table below.
   Don't otherwise edit the content.
2. **Check the file size.** GitHub warns about files over 50 MB and rejects files over 100 MB. Large
   exports can be compressed (e.g. `session_<id>.jsonl.gz`); keep the original file name inside.
3. **Don't edit, summarise or reconstruct conversations.** If a session can't be exported, record
   that below instead of writing a substitute.

## Export log

Fill this in as files are added.

| File | Session | Exported on | Exported from | Redactions |
| --- | --- | --- | --- | --- |
| _none yet_ | | | | |

## Git

This directory is explicitly un-ignored in the repository's `.gitignore` (`!agent-sessions/**`), so
every file placed here, including `.log` files that the global `*.log` rule would otherwise
exclude, is picked up by `git add`. Check with:

```bash
git check-ignore -v agent-sessions/<file> || echo "not ignored"
```
