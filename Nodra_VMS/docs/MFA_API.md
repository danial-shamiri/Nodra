# MFA HTTP interface

Send JSON bodies on same-origin POSTs and retain the HttpOnly session cookie. LAN use requires HTTPS. The server rotates the restricted cookie when entering recovery confirmation, then again at full authentication.

| Request | Purpose |
|---|---|
| POST /api/setup or /api/login | Submit name and password; receive pending phase |
| GET /api/session | Read anonymous, restricted or authenticated status |
| POST /api/password | Complete required initial password change |
| GET /api/mfa/status | Read phase and expiry. Enrollment also returns a private local SVG QR and manual key |
| POST /api/mfa/otp | Submit code as a six-character string; enrollment returns recovery codes |
| POST /api/mfa/recovery | Consume one recovery code after password authentication |
| POST /api/mfa/regenerate | Replace lost pending recovery codes during confirmation |
| POST /api/mfa/acknowledge | Send stored=true to finish enrollment |
| POST /api/mfa/cancel | Invalidate the current restricted challenge |
| POST /api/account/mfa/regenerate | Submit password and fresh code to replace all recovery codes |
| GET /api/admin/mfa | Superadmin user status, effective policy, event counts and paged events |
| GET /api/admin/mfa?clock=1 | Query local Windows Time service |
| POST /api/admin/mfa | action, reason, password, code and target id for reset/revoke/unlock, or policy object for policy update |

Audit query parameters include user, event, source, correlation, outcome, from, to, hours and zero-based page. Each events page contains at most 50 entries. UTC date ranges include both dates. Use hours=24, 168 or 720 for rolling windows.

On expired challenge begin a new login. Invalid codes and out-of-stage requests fail without granting application access. A 429 indicates temporary throttling or lockout. Clients must treat setup keys, restricted cookies and recovery responses as confidential.
