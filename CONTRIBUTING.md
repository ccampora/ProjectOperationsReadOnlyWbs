# Contributing

This is a community preview for Dynamics 365 Project Operations. Contributions
are accepted under the [MIT license](LICENSE); submit only material you have the
right to contribute. This project is not an official Microsoft product.

## Development

Use Windows, Node.js 24 LTS/npm, and .NET SDK 8 or later. From a clean checkout:

```powershell
.\scripts\Build.ps1
```

The build restores locked npm dependencies, generates PCF manifest types before
lint/type checking, runs synthetic tests, and builds and verifies both solution
packages. GitHub Actions runs the same entry point on a fresh Windows checkout.
It does not authenticate to Dataverse or deploy anything.

Keep changes focused and add tests for changed behavior. Preserve read-only
signed-in-user access, project scoping, explicit unavailable states, and matching
resource keys/placeholders across languages. Follow existing formatting.

## Issues and pull requests

- Describe expected/actual behavior and reproducible steps with synthetic data.
- Include toolchain versions and relevant sanitized validation output.
- Do not upload customer names, environment/tenant/record IDs, tokens, HAR files,
  production logs, or customer screenshots. Review all attachments before sharing.
- Keep generated files, dependencies, and release ZIPs out of commits.
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

Before submitting, run the build and inspect the exact staged changes with
`git diff --cached` and `git diff --cached --name-only`. The automated privacy
guard catches selected patterns, not every possible disclosure. Use the
[release checklist](docs/RELEASE-CHECKLIST.md) when preparing a public release.
