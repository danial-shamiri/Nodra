# Nodra VMS

| Folder | Contents |
| --- | --- |
| 01-server | Windows launcher, HTTP API, account security, database migration, ONVIF and camera health checks, video workers |
| 02-web | Browser assets and login page |
| 04-docs | Test guide and operator notes |
| tests | Local verification for the maintainer |

## Run

1. Stop the previous Nodra VMS process.
2. Install database dependencies with the launcher’s Python interpreter using `python -m pip install -r 01-server/requirements-db.txt`. PostgreSQL defaults to `05-database/pgdata`. Exclude both `05-database/` and `database/` from source packages. See [the database diagram](04-docs/database-schema.svg). Keep the existing data under `%LOCALAPPDATA%\NodraVMS`. If you use `NODRA_DATA`, retain that setting and keep the directory outside the project.
3. Run `Start-Nodra.cmd` on the Windows host. For a new installation, create the first administrator in the local browser.
4. Sign in with an existing account to open the dashboard and update its password hash. New accounts require at least 12 characters.

Install Python 3.11 or later, FFmpeg and 64-bit VLC 3.x on the Windows host. The video worker uses the system VLC installation.

Both Windows launchers prefer the project’s `.venv`. To keep PostgreSQL executables outside shared runtime caches, run `python -m venv --system-site-packages .venv` and `.venv\Scripts\python.exe -m pip install --ignore-installed -r 01-server/requirements-db.txt` during setup. Stop Nodra and its private database before replacing that environment. An already running PostgreSQL instance keeps using its original executable until restarted.

## Environment variables

The launchers read the Windows process environment. The project does not use a `.env` file. Set overrides in PowerShell before you run the launcher, for example `$env:NODRA_PORT = '8765'`.

| Variable | Purpose | Default |
| --- | --- | --- |
| `NODRA_BIND` | IPv4 address the service listens on | `127.0.0.1` for local use, or the private IPv4 address of the default route for LAN use |
| `NODRA_PORT` | HTTP or HTTPS port | `8765` for local use, `8766` for LAN use |
| `NODRA_DATA` | Directory for logs, exports and any legacy SQLite database | `%LOCALAPPDATA%\NodraVMS` |
| `NODRA_PG_ROOT` | Directory that holds the PostgreSQL cluster | `05-database/`; legacy `database/` if only that cluster exists |

| `NODRA_TLS_CERT`, `NODRA_TLS_KEY` | Paths to the certificate chain and its private key | LAN launcher uses a local certificate under `%LOCALAPPDATA%\NodraVMS\tls` when neither path is provided |

## LAN access

Provision a certificate that the client browsers trust. Include the service IP address as a subject alternative name. Keep the PEM private key outside this project, with read access limited to the Windows account that runs Nodra VMS and its administrators.

Set `NODRA_TLS_CERT` and `NODRA_TLS_KEY` to the certificate chain and its service key in the shell that launches Nodra. Stop the local service before you start `Start-Nodra-LAN.cmd`. It selects the private IP on the host's default route. Set `NODRA_BIND` in this shell if you need to use a specified IP address.

Give users the HTTPS address. The browser receives the interface files and content allowed by their account. Keep the source package on the host or in the maintainer's repository.

Include `02-web/iran-counties.pack` with the server files. It contains the 484 county records and a street atlas covering the cities and towns mapped in the [Iran OpenStreetMap extract from Geofabrik](https://download.geofabrik.de/asia/iran.html). The dashboard loads compressed map tiles only as users zoom and pan. Before the atlas changes, the browser can reuse versioned map responses from its private HTTP cache. The map works without an external connection. Recorder locations displayed on the map are schematic.

The street atlas uses [OpenStreetMap data under the ODbL](https://www.openstreetmap.org/copyright). To refresh the street data, install `osmium` and run `python tools/build_iran_streets.py iran-latest.osm.pbf 02-web/iran-counties.pack`. The builder retains the county records and replaces the street tiles and place index.

## Credentials and private data

- Nodra account passwords use PBKDF2-HMAC-SHA256 with a unique random salt and 600,000 iterations. Existing hashes are upgraded on successful sign-in.
- Signed-in users can change their password from the account menu. Changing it replaces their current session and revokes their other sessions.
- Camera and recorder passwords use Windows DPAPI for storage. Use the same Windows account when you restart the service. When moving the service to another computer, you may need to enter device secrets again.
- The video worker receives its authenticated RTSP address through a private pipe. Keep passwords in the password field. Use the stream path field for the path that the device provides.
- Keep the data directory, logs, exported clips, certificates and private keys outside the distributed source package. Share the application with operators through the browser.

## Recorder playback

After access checks, /api/replay reads the selected time range from the recorder over RTSP. VLC passes the compressed stream to FFmpeg, which copies the video into fragmented MP4 for HTTPS delivery. Each viewer decodes the original H.264 or HEVC video locally. HEVC recordings require compatible client hardware, drivers and browser support. There is no server transcoding fallback. Each open camera still uses recorder bandwidth and server resources for transport, packaging and TLS.

## Database backups

The superadmin can create a PostgreSQL backup from **Backup management**. Use a folder on the server or a writable SMB share such as `\\192.168.1.20\Backups` or `smb://192.168.1.20/Backups`. Windows accesses the share as the account running Nodra. Leave the local path blank to use the `backups` subfolder in the Nodra data directory.

The backup includes PostgreSQL data such as settings, accounts and channel records. Exported video files, TLS keys and the PostgreSQL service credential live outside the database. Recorder passwords remain protected by Windows DPAPI.

## Verify

Run `python -B tests\verify.py` from the project root. The test uses a temporary database.

## Moving existing accounts

Stop the app and PostgreSQL before copying the complete active database directory to a compatible Windows installation with the same PostgreSQL major version. Keep it outside Git. Under the new Windows user, run `python 01-server/postgres_local.py --bind` once and enter the PostgreSQL administrator credentials. This validates the login and stores it with Windows DPAPI. It does not reset either password. Recorder credentials protected by the old Windows profile may need re-entry.

## Offline Google Authenticator

Interactive sign-in requires MFA after installing this release. Review the [Windows rollout instructions](docs/MFA_INSTALLATION.md), [user guide](docs/MFA_USER_GUIDE.md), [administrator guide](docs/MFA_ADMIN_GUIDE.md), [recovery procedure](docs/MFA_RECOVERY.md) and [implementation report](docs/MFA_TEST_REPORT.md).
