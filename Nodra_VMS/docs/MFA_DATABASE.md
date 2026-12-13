# PostgreSQL storage

| Table | Data and lifecycle |
|---|---|
| user_mfa | One credential per users.id, encrypted active and pending seeds, key identifier, challenge digest, current phase and expiry, password-salt binding, replay counter, failures, lockout, enrollment/verification timestamps and session generation |
| mfa_recovery | Per-user digest and time of consumption. The composite primary key prevents duplicate codes for an account |
| mfa_events | Timestamp, event identifier, subject, source, correlation and optional administrator/reason. Timestamp index supports retention and date filtering |
| mfa_policy | Single checked row with validated numeric policy overrides |

The schema is additive and idempotent. User MFA rows are created after successful password verification. The secret and codes become usable as an enrolled credential only after acknowledgement. The transactional pre-migration lock prevents parallel application starts from applying the upgrade twice.
