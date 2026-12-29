# Changelog



All notable changes to **Harbor (`frank6com.harbor`)** are documented in this file.



## [0.2.0] - 2026-12-29

### Added
- Safe child-process executor (`execFile` without shell interpolation) with full macOS/Linux user CLI `PATH` resolution.
- Deep root orchestration project auto-discovery (`workspace.manifest.yaml`, `.gitmodules`, nested Git sub-repos, `sops/*.md`, `.agents/skills/*`).
- `.harbor/` workspace scaffolder, sub-repository topological dependency sorter, and GitHub Actions workflow scanner.
- Serverless Git atomic distributed task lock manager (`refs/harbor/locks/*`) using Git plumbing (`hash-object`, `mktree`, `commit-tree`, lease push).

## [0.1.0] - 2026-12-29

### Added
- Orca Plugin v2 manifest (`frank6com.harbor`), TypeScript config, MIT license, and bilingual i18n dictionary.
- Shared multi-repo workflow domain schema, typed Panel/Editor <-> Worker RPC protocol, and zero-dependency YAML parser with 3-way DAG merge.
- Dynamic pipeline step projection helpers and baseline workflow templates (`dual_gate`, `fast_single_gate`, `lean_direct`).
