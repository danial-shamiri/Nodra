# Troubleshooting

| Symptom | Action |
|---|---|
| Valid-looking code rejected | Confirm issuer/account, wait for the next unused code, check phone time and server UTC. Query Windows Time in administration or run w32tm /query /status on the server. Use a trusted internal time source for isolated LANs |
| Sign-in expired | Restart at the password form. A second login on the same account supersedes the first challenge |
| Recovery list disappeared after refresh | During pending confirmation generate a replacement batch; only the latest set is valid |
| Temporary lock | Wait the configured interval or ask a second authorized administrator to verify identity and unlock |
| Keyring unavailable after moving hosts | Restore the matching protected export under the destination service identity before login |
| Database backup failed during upgrade | Check disk space, service ACLs and pg_dump availability. Repair the destination and restart during the approved window |

For investigation record the UTC time, event, source address and correlation ID. Never attach credentials, setup QR images or cookies to incident tickets.
