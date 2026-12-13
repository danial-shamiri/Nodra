# Runtime configuration

NODRA_DATA is outside the application directory. NODRA_PG_ROOT selects the PostgreSQL data root. LAN mode uses NODRA_TLS_CERT and NODRA_TLS_KEY. MFA uses the Windows identity running Nodra to unwrap the keyring.

| Environment setting | Default | Accepted values |
|---|---:|---|
| MFA_CHALLENGE_TIMEOUT_SECONDS | 120 | 30–120 |
| MFA_ENROLLMENT_TIMEOUT_SECONDS | 600 | 60–600 |
| MFA_RECOVERY_CONFIRM_TIMEOUT_SECONDS | 300 | 30–300 |
| MFA_MAX_FAILED_ATTEMPTS | 5 | 1–5 |
| MFA_LOCKOUT_SECONDS | 300 | 300–3600 |
| MFA_AUDIT_RETENTION_DAYS | 180 | 30–3650 |
| MFA_LOG_LEVEL | INFO | Python logging level name |

The application reads environment defaults at startup. Saved administrator policy values take precedence. Existing challenges keep their issued deadline. Expired challenges are rejected at verification; cleanup runs on login or administration at most once per minute. Database audit retention and the existing rotating server log operate independently.

The fixed credential profile is issuer Nodra VMS, HMAC-SHA1, six digits, 30 seconds, and at most one neighboring interval. Changing the credential profile requires a migration and coordinated re-enrollment. Sessions expire after eight hours. There is no remembered-device exception.
