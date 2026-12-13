# Authentication architecture

Nodra runs a threaded Python HTTP server, PostgreSQL through psycopg, and a plain JavaScript client. Interactive identities live in users. The existing PBKDF2-SHA256 password verifier upgrades older hashes at login. Local bootstrap still requires an empty user table. Recorder/device credentials use a separate authentication path.

Successful password verification now creates a restricted challenge. An initial password change, when required, precedes enrollment. A new user receives a pending credential, proves possession, saves recovery codes, then acknowledges them. Returning users prove possession with TOTP or one unused recovery code. Only completion issues an application session. One active challenge per user means beginning another login supersedes an unfinished login.

PostgreSQL serializes OTP and recovery use per account. Sessions stay in process memory with the account password salt, role and MFA generation checked on API access. Restarting the process signs users out. Static assets and camera map tiles retain their own caching rules. Authentication responses use Cache-Control no-store.
