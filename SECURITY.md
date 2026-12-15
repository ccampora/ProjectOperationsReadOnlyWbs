# Security policy

## Supported versions

This project is a community preview provided without warranty or a security
certification. Fixes target the latest source and preview release; there is no
commitment to backport fixes or provide a response-time SLA.

## Reporting a vulnerability

Do not post exploit details, credentials, or customer data in a public issue.
Use **Security > Advisories > Report a vulnerability** in this GitHub repository
when private vulnerability reporting is enabled. Maintainers must enable that
feature before publication. If the private reporting button is unavailable,
do not open a public vulnerability report; use an established private channel
to the repository owner.

Include affected versions, impact, and minimal reproduction steps using synthetic
data. Never send live tokens or access to a customer environment.

## Boundaries

The component uses the signed-in user's Dataverse access. It does not grant
permissions or establish licensing entitlement. Form/tab visibility is not an
authorization boundary. Test restricted-user access in each intended environment.

CI checks are not a penetration test, exhaustive secret scan, or production
approval. See the [release checklist](docs/RELEASE-CHECKLIST.md).
