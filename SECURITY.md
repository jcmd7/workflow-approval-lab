# Security guidance

## Supported scope

The lab uses real local IndexedDB transactions with a simulated operator and local provider. The browser owner controls both databases and application code. Workspace and hash checks are logical lab checks, not authenticated tenant isolation or a production security boundary.

This repository is a portfolio demonstration. Keep credentials, real personal/customer data, private recordings and operational configuration outside Git and static assets. Do not enter a real API key into this demo. Environment examples, if present, contain placeholders only.

## Reproduce the release checks

```sh
bash scripts/check-secrets.sh
npm audit
```

The script scans the complete committed `HEAD` tree and available Git refs/history, with redacted output. CI checks out full history. Gitleaks 8.30.1 is pinned; the Linux x86-64 download is verified against a pinned SHA-256 before execution. On another platform, install that version of Gitleaks first. No source or candidate credential is uploaded by this scanner. npm audit queries the public registry using dependency metadata.

These checks do not inspect uncommitted/ignored local files, hosting secrets, all possible binary encodings, other repositories or unknown dependency vulnerabilities. Do not copy scanner output containing a credential into a public issue. If a real key is exposed, revoke/rotate it at its issuer; deleting the file or rewriting history alone is insufficient.

## Reporting

Use GitHub's private vulnerability-reporting feature when enabled, or a private channel agreed with the repository owner. Share minimal reproduction steps, affected commit and impact. Keep live keys and personal files out of public reports. Public issues can discuss nonsensitive improvements.

See the dated [review and its limits](docs/SECURITY-REVIEW.md).
