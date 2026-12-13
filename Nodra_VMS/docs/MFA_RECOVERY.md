# Backup, rotation and rollback

Use the existing backup administration page for a PostgreSQL custom-format dump. Back up the MFA keyring separately under the service identity. Prefix the following commands with the project virtual-environment Python interpreter:

    01-server/mfa_keys.py --export E:\offline\nodra-mfa.keys
    01-server/mfa_keys.py --rotate
    01-server/mfa_keys.py --restore E:\offline\nodra-mfa.keys

Export creates a new file, prompts privately for a passphrase of at least 16 characters, and encrypts the key material using scrypt and AES-GCM. Keep the passphrase separately. Rotate during a maintenance window, then export again. Retained previous key IDs support older snapshots. Preserve existing recorder credentials and their existing DPAPI recovery arrangements separately.

Restore drill: stop the test application, restore the dump with pg_restore --exit-on-error into a new database, use an empty test NODRA_DATA, then restore the keyring under the intended Windows identity. Start the isolated application, check row counts and test an enrolled test account. Always restore a keyring containing every key used by the selected database snapshot. Time travel restores old recovery hashes and replay state; invalidate outstanding challenges and replace potentially resurrected recovery credentials before accepting real traffic.

Before rollback preserve the current database, keyring and post-upgrade activity. Stop traffic. To reproduce the prior state use the previous release against a separate restored pre-mfa-*.dump, verify administrator access on an isolated host, reconcile intervening writes and obtain operational authorization before switching traffic. Keep access restricted during rollback since the prior release accepts passwords alone.

A user can sign in once with a stored recovery code. Identity-verified reset by another enrolled superadmin recovers a lost device. Losing all administrator factors and recoveries requires a controlled organizational restore. No emergency password-only login is provided by this release.
