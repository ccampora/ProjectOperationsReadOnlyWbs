# Public preview release checklist

This is a release gate, not evidence that these steps have already passed.
Local builds do not certify imports, licensing, or production readiness.

## Before making the repository public

- [ ] Confirm publication rights for code, documentation, translations, and assets.
- [ ] Retain the MIT [license](../LICENSE) and review
      [third-party obligations](../THIRD-PARTY-NOTICES.md).
- [ ] Review the exact staged file list and content, not the whole working folder.
      Exclude dependencies, generated directories, local settings, customer evidence,
      screenshots, credentials, and unreviewed archives.
- [ ] Review any Git history before pushing. If it contains customer information
      or secrets, do not publish that history; removal from the latest files alone
      does not remove prior content. Revoke exposed credentials where applicable.
- [ ] Enable GitHub private vulnerability reporting, secret scanning/push protection
      where available, and dependency alerts. Use read-only default workflow
      permissions and protect the default branch with required CI checks.
- [ ] Ensure contribution/security guidance is discoverable. Do not imply Microsoft
      endorsement, support, or that API access establishes license entitlement.

## For each preview release

- [ ] Run the build from a fresh checkout with Node.js 24 and .NET SDK 8+ on Windows.
      CI must pass on the exact commit being released.
- [ ] Review dependency license changes and generated bundle notices.
- [ ] Confirm ZIP identities, checksums, and control-only inventory match
      `package-verification.json`. Select only the current version; do not attach
      older ZIPs that happen to remain in a local output directory.
- [ ] Import the managed package into a separate clean, approved test environment;
      do not import over an unmanaged installation of the same solution.
- [ ] Run Solution Checker and resolve or explicitly document relevant findings.
- [ ] Run the [integration scenarios](INTEGRATION-TESTS.md), including real
      least-privilege/restricted users, project switching, dates/time zones,
      accessibility, and enabled-language rendering.
- [ ] Keep customer evidence outside the repository. Public demonstrations must
      use synthetic data.
- [ ] Obtain target-environment licensing confirmation separately.
- [ ] Create a GitHub **prerelease**, attach only reviewed packages, checksums,
      verification results, LICENSE, and THIRD-PARTY-NOTICES.md. Do not commit ZIPs.
      Describe prerequisites, installation, known limitations, validation actually
      performed, and any unverified scenarios. Never present unrun checks as passed.

CI uploads short-lived build artifacts for review; it never creates a public
release or deploys to an environment. Repository settings, GitHub publication,
and live-environment checks require separate authorized actions.
