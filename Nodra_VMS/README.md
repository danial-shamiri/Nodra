# Nodra VMS

| Folder | Contents |
| --- | --- |
| 01-server | Windows launcher, HTTP API, account security, database migration, ONVIF and camera health checks, video workers |
| 02-web | Browser assets and login page |
| 04-docs | Test guide and operator notes |
| 05-tests | Local verification for the maintainer |

## Run

1. Stop the previous Nodra VMS process.
2. Install database dependencies with the launcher’s Python interpreter using `python -m pip install -r 01-server/requirements-db.txt`. PostgreSQL stores its cluster under `database/pgdata` in the project. Exclude the entire `database/` folder from source packages. See [the database diagram](04-docs/database-schema.svg). Keep the existing data under `%LOCALAPPDATA%\NodraVMS`. The updated service migrates the existing database on first start. If you use `NODRA_DATA`, retain that setting and keep the directory outside the project.
3. Run `Start-Nodra.cmd` on the Windows host. For a new installation, create the first administrator in the local browser.
4. Sign in with an existing account to open the dashboard and update its password hash. New accounts require at least 12 characters.

Install Python 3.11 or later, FFmpeg and 64-bit VLC 3.x on the Windows host. The video worker uses the system VLC installation.

## Environment variables

The launchers read the Windows process environment. The project does not use a `.env` file. Set overrides in PowerShell before you run the launcher, for example `$env:NODRA_PORT = '8765'`.

| Variable | Purpose | Default |
| --- | --- | --- |
| `NODRA_BIND` | IPv4 address the service listens on | `127.0.0.1` for local use, or the private IPv4 address of the default route for LAN use |
| `NODRA_PORT` | HTTP or HTTPS port | `8765` for local use, `8766` for LAN use |
| `NODRA_DATA` | Directory for logs, exports and any legacy SQLite database | `%LOCALAPPDATA%\NodraVMS` |
| `NODRA_PG_ROOT` | Directory that holds the PostgreSQL cluster | `database/` in the project |
| `NODRA_TLS_CERT`, `NODRA_TLS_KEY` | Paths to the certificate chain and its private key | LAN launcher uses a local certificate under `%LOCALAPPDATA%\NodraVMS\tls` when neither path is provided |

## LAN access

Provision a certificate that the client browsers trust. Include the service IP address as a subject alternative name. Keep the PEM private key outside this project, with read access limited to the Windows account that runs Nodra VMS and its administrators.

Set `NODRA_TLS_CERT` and `NODRA_TLS_KEY` to the certificate chain and its service key in the shell that launches Nodra. Stop the local service before you start `Start-Nodra-LAN.cmd`. It selects the private IP on the host's default route. Set `NODRA_BIND` in this shell if you need to use a specified IP address.

Give users the HTTPS address. The browser receives the interface files and content allowed by their account. Keep the source package on the host or in the maintainer's repository.

The dashboard loads road details as users zoom across Iran. Include `02-web/iran-counties.pack` with the server files; the archive serves all 484 counties without a connection to an external map service.

## Credentials and private data

- Nodra account passwords use PBKDF2-HMAC-SHA256 with a unique random salt and 600,000 iterations. Existing hashes are upgraded on successful sign-in.
- Camera and recorder passwords use Windows DPAPI for storage. Use the same Windows account when you restart the service. When moving the service to another computer, you may need to enter device secrets again.
- The video worker receives its authenticated RTSP address through a private pipe. Keep passwords in the password field. Use the stream path field for the path that the device provides.
- Keep the data directory, logs, exported clips, certificates and private keys outside the distributed source package. Share the application with operators through the browser.

## Verify

Run `python -B 05-tests\verify.py` from the project root. The test uses a temporary database.
