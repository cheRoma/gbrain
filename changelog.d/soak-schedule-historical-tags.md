The production soak scheduler skips release tags that predate its workflow,
instead of dispatching a workflow that does not exist at that tag. A later
release that removes the workflow still fails. Prior soak failures and
unreadable run evidence continue to block the scheduler.
