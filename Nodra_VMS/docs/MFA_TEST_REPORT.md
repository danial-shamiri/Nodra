# MFA implementation and verification report

## Implementation

- Windows Python HTTP service, PostgreSQL, psycopg, vanilla JavaScript with Persian and English, existing PBKDF2-SHA256 and cookie sessions. PyOTP 2.9.0, qrcode 8.2, cryptography 51.0.1 and colorama 0.4.6 were installed in the development environment. The direct dependency versions were checked against OSV at implementation time.
- New server modules are 01-server/mfa.py and 01-server/mfa_keys.py. New tests are tests/mfa_browser.py, tests/mfa_browser.cjs and tests/mfa_upgrade.py. Modified server files are requirements-db.txt, schema.sql, storage.py and web.py. Modified browser files are login.js, application.js, application.css and index.html. tests/verify.py now exercises MFA on existing workflows. README.md, CHANGELOG.md and this documentation set cover deployment and recovery.
- Additive tables track credentials, recovery digests, audit events and policy. A disposable migration preserved the existing account and produced a restorable pre-upgrade dump. Production migration and service restart remain pending.
- The login page supports forced initial password change, local QR/manual key, OTP, recovery sign-in, and recovery code confirmation. Account settings let users replace recovery codes. The superadmin page manages policy, resets, unlocks, session revocation and log filters/JSON pagination. The existing single-instance architecture remains in use.
- Refer to MFA_API.md for routes, MFA_CONFIGURATION.md for runtime settings and log retention, MFA_SECURITY.md for controls and standards, MFA_INSTALLATION.md for required production actions, and MFA_RECOVERY.md for backup and rollback. MFA events use the GOOGLE_AUTHENTICATOR namespace and the existing rotating server log.

## Executed tests

| Test | Result |
|---|---|
| python -B tests/verify.py | Pass. Existing application regression cases, real PostgreSQL, restricted-session access control, time tolerance, replay, recovery race, challenge expiry, lockout, administrator reset and re-enrollment |
| python -B tests/mfa_browser.py | Pass. Chrome enrollment, SVG image loading, manual key, refresh, copying and downloading recovery codes, confirmation, admin view and recovery login. The fixture blocks non-loopback Python socket traffic and rejects browser requests outside the test origin |
| python -B tests/mfa_upgrade.py | Pass. Additive migration of a preexisting fixture and full pg_restore into another database. Key rotation and passphrase-protected restore recovered the encrypted credential |
| node --check | Pass for updated login and application scripts |

Browser verification used standards-compatible generated codes. A physical phone scan, NIC-disconnected deployment, production NTP check, administrator onboarding and live recorder traffic require the target environment. Production load, DB query plans, cleanup throughput and long-running memory were outside the measured fixture. Log severity, application-wide session lifetime and TOTP interoperability settings are constrained to the implemented controls. Health diagnostics report the available checks and Windows Time output.

## Performance

Six sequential requests per measurement on disposable local Windows/PostgreSQL compared the preceding commit with the integrated version. Median password step 454.37 to 481.82 ms. Median authenticated session request 52.30 to 46.32 ms. Median complete login 454.37 to 552.06 ms with recovery as the added factor. Median recovery HTTP step 67.20 ms. Process CPU time / elapsed time was 82.0% and 75.6% during the short respective fixtures. A separate 100-call fixture measured median TOTP verification including DPAPI/AES at 0.42 ms. QR generation measured 13.36 ms median over 10 calls. These figures characterize the in-process authentication workload and its local HTTP round trips. Recorder traffic and device decode workloads need separate production measurements.
