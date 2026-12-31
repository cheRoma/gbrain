Fix upgrade-matrix runs in forks: use the default branch as the trusted
harness, qualify the fork's head, and fetch historical releases from their
publisher. Update js-yaml to the patched release.

Align the Rust workflow assertions with GitHub-hosted runners and give cold
unit jobs 35 minutes to finish before timing weights are available.
