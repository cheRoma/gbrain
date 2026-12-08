**Partial clones keep syncing locally available files on older Git versions.**

### Fixed
- When Git cannot read an unfetched blob's size, sync preserves its identity and reports `git_object_missing` while continuing to import available files.

### For contributors
- Isolate imported PostgreSQL preparation suites so provider hooks stay within their own suite.
- Include downstream database-guard preloads in macOS test selection and allow an explicit migration-test baseline.
