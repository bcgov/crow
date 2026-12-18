# Security policy

## Reporting a vulnerability

Please report suspected security vulnerabilities in Crow privately through
[GitHub private vulnerability reporting](https://github.com/bcgov/crow/security/advisories/new).
This is the preferred way to contact the repository maintainers about a
security issue. A GitHub account is required.

**Do not disclose vulnerability details in public issues, discussions, or pull
requests.** Use public issues for non-sensitive bugs and feature requests only.

If you cannot use GitHub private reporting, contact
`ISBOperations [at] gov [dot] bc [dot] ca` with the subject
`Crow security report`. 

Do not send passwords, tokens, personal information, or confidential information
through either reporting route.

## What to include

Where possible, provide:

- The affected Crow release, tag, or commit and relevant file paths.
- The affected agent, skill, script, or installation workflow, and the AI
  client or tool versions needed to reproduce the issue.
- A description of the vulnerability, its impact, and any required permissions
  or conditions.
- Minimal reproduction steps or a proof of concept using synthetic data.
- Any known mitigations or suggested fixes.

Report vulnerabilities in third-party clients, models, packages, or MCP servers
to their respective maintainers. If Crow's own instructions, configuration, or
scripts contribute to the issue, please also report that contribution here.

## Versions and updates

Use the [latest stable release](https://github.com/bcgov/crow/releases/latest)
and follow the [installation and update guidance](README.md#updating-an-installation).
Reports about any Crow version are welcome. This policy does not promise
backported fixes or long-term support for older releases.

Exact-version installations remain pinned until explicitly updated. The default
branch may contain unreleased changes and is not the same as a stable release.

## Coordinated disclosure and safe testing

Please allow maintainers an opportunity to assess the report and coordinate
remediation and disclosure before publishing technical details. Response and
remediation times depend on the issue; this policy does not establish a fixed
service-level commitment.

Test only systems and repositories you own or are explicitly authorized to
assess. Use isolated environments and synthetic data; do not access another
person's data, disrupt services, or test against production without permission.
This policy does not grant authorization to test government or third-party
systems.
