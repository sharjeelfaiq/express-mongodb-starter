# AGENTS.md

Guidance for AI coding agents working in this repository. See CLAUDE.md for commands and architecture.

## CodeGraph and Graphify

Both indexes are local, gitignored, and built separately on each machine, so check that one exists before relying on it. Building or rebuilding an index is the user's decision.

- If `.codegraph/` exists, use CodeGraph first to find code, trace callers and dependencies, and judge the impact of a change.
- If `graphify-out/` exists, use Graphify for architecture, documentation, and requirements questions that span files.
- If neither exists, or the answer is incomplete, use search and file reading.

Avoid asking both tools the same question. Graph output can be out of date or inferred, so check it against the source before changing code. It does not replace running the tests.
