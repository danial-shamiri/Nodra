# Nodra Plan Designer — PostgreSQL deployment

For a new installation use [the manager](Manual.md) from the full source tree. It creates isolated volumes and uses Compose DNS without a fixed subnet. SSH is opt-in on new installations. The following details describe the original deployment only.

The running Compose project is named nodra-server. The only live source tree is
/workspace/Nodra/Nodra_Plan_Designer on the external volume nodra_plan_designer_workspace.
Use SSH on 127.0.0.1:2222 as d.shamiri. The web endpoint is http://127.0.0.1:8788/.
The Git checkout is sparse, restricted to Plan Designer. Do not push without an explicit request.

## Restart or recreate on this host

Run these PowerShell commands from Windows. The first command works even when the app has stopped:

    docker run --rm -v nodra_plan_designer_workspace:/workspace:ro --entrypoint cat nodra-plan-designer:pg /workspace/Nodra/Nodra_Plan_Designer/compose.yaml | docker compose -p nodra-server -f - up -d
    docker compose -p nodra-server ls
    docker exec -u d.shamiri -w /workspace/Nodra/Nodra_Plan_Designer nodra-server-plan-designer-1 git status --short

From 05-container-management, prefer `pwsh ./Nodra.ps1 start` and `pwsh ./Nodra.ps1 stop` to keep existing container settings. Recreating via Compose uses automatic networking instead of the original fixed LAN IP. Preserve all four volumes and the keys. Use the Dockerfile in this checkout to rebuild the image tag nodra-plan-designer:pg. If dependencies change, install with npm ci from the checkout as the workspace owner before restarting the services.

## Data and authentication

Fresh databases include an initial administrator. Replace the temporary password with at least 8 characters before accessing the application. Existing accounts are preserved.
Passwords use salted scrypt; session cookies are HTTP-only and expire server-side after 12 hours.
The administrator grants global or scoped roles via management; a grant with no scope is global.
User administration is a trusted global privilege. Users initially have no permissions.
Plans are saved with optimistic version checks. A conflict does not overwrite another user's version.
The first schema initialization loads 04-maps/Plans/backup.json exactly once. Old browser plans can be copied through plan management on their original origin or imported from a legacy ZIP. Each import creates additional plans; it never overwrites or removes originals. No new plan data is written to browser storage.

Set a private IPv4 HTTP(S) still-image URL or RTSP stream for each camera in management.
For an NVR include the channel in the vendor-specific path. Supply credentials in the separate fields.
Changes to endpoint require re-entering credentials. Geographical coordinates are decimal degrees;
map X/Y use editor units (30 per metre); height is in metres. Captures are off until configured.
Default capture interval: 300 seconds. A blank retention field means indefinite retention.
The worker checks schedules every five seconds and creates monthly partitions automatically.

## Backup and recovery

The database volume is nodra_plan_designer_postgres_data. The backup service writes a PostgreSQL
custom dump every 24 hours to nodra_plan_designer_database_backups and prunes files older than seven days.
Verify a dump with pg_restore --list. To test recovery, restore into a separate empty database
using pg_restore --exit-on-error --no-owner as its owner. Never restore over live data.
Keep an independent protected copy of the database dumps, workspace and the volume
nodra_plan_designer_keys. The latter holds the SSH identity, password verifier, database secrets and
AES key for camera credentials. Do not publish it or print its contents. Restoring a database
without the matching encryption key requires re-entering camera credentials.
On another host transfer the workspace, keys, database and backup volumes with ownership intact,
create the project network and rebuild the image before starting Compose. This is a stateful deployment,
not a standalone static site.
