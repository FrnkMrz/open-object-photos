# Repository contribution workflow

- Make repository changes on a feature branch; do not commit directly to `main`.
- Add or update regression tests when behavior changes, and run the relevant tests and repository checks before opening a pull request.
- Keep user and developer documentation current when behavior, setup, or workflows change.
- Push a reviewable branch and open a pull request for the user to approve and merge. Do not merge pull requests unless the user explicitly asks.
- Do not publish a release or move an existing release tag without a merged release pull request and passing required checks.

## Code Review Rules

### Location and metadata privacy
- Preserve the photo metadata contract: GPS is retained only where the format requires it; camera identifiers, serial data, and capture time are removed. Flag exact query coordinates being sent to a reader or registry service. Safe path: readers fetch fixed geographic cells around a point.
- Keep public formats and readers backward-compatible. Flag changes to schemas, EXIF validation, coordinate bucketing, or public APIs without migration or compatibility coverage.

### Submission and publication gates
- Do not bypass redaction, rights confirmation, content scanning, or the second-person review required before publication. Treat browser-provided checkboxes as user intent, not as a substitute for server-side publication gates.
- Preserve idempotent retry behavior for photo submissions. An ambiguous GitHub response must not create duplicate submissions or lose the user's queued photos; closed unmerged pull requests must not be silently treated as published.

### Sensitive data and operations
- Never log access tokens or raw photo bytes. Review changes to GitHub token scope, private source repositories, publishing workflows, and deletion paths for least privilege, explicit user intent, and recoverable error handling.
