Fork nightlies now check PostgreSQL without building or requiring the Rust
engine. The PostgreSQL gate fails on missing reports, incomplete CLI/MCP
checks, import failures or incomplete retrieval. Failure issues describe the
PostgreSQL results. The upstream three-engine nightly keeps its Rust gate.
