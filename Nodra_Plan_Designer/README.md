# Nodra Plan Designer

Nodra Plan Designer is a browser-based editor for drawing floor plans and planning equipment layouts. Draw and measure walls, arrange furniture and network equipment, and visualize camera coverage and access point range. A sample floor is included so you can try the editor before starting your own plan.

The Docker stack uses PostgreSQL 16 to store plans, preferences, camera settings, and snapshots. Users, groups, roles, and resource scopes control access. See the [Container Management Manual](05-container-management/Manual.md) for deployment and administration.

## Install on a new Docker host

Install Git, PowerShell 7, and Docker with Linux containers. Docker Compose must support the `up --wait` option. Internet access is required for the initial build and dependency installation.

```powershell
git clone --filter=blob:none --sparse https://github.com/danial-shamiri/Nodra.git
cd Nodra
git sparse-checkout set Nodra_Plan_Designer
cd Nodra_Plan_Designer/05-container-management
pwsh ./Nodra.ps1 install
```

Open [Plan Designer](http://127.0.0.1:8788/) after the services become healthy. Follow the [first-run instructions](05-container-management/Manual.md#2-install-on-a-new-computer) for administrator access. A fresh installation creates its own database. To bring over existing plans, users, and camera data, restore a database backup using the procedure in the manual.

## Manage an existing installation

Run commands from `05-container-management` on the Docker host. Use the same Docker context and project name for each command.

| Command | What it does |
| --- | --- |
| `pwsh ./Nodra.ps1 menu` | Open the interactive menu. |
| `pwsh ./Nodra.ps1 start` | Start all four services and wait for readiness. |
| `pwsh ./Nodra.ps1 stop` | Stop the services and retain their data volumes. |
| `pwsh ./Nodra.ps1 restart` | Stop and start the services. |
| `pwsh ./Nodra.ps1 status` | Show container states, published ports, and the web address. |
| `pwsh ./Nodra.ps1 backup` | Create a database backup in the backup volume. |
| `pwsh ./Nodra.ps1 logs -Service db -Tail 30 -Follow` | Follow the database logs. Press Ctrl+C to exit. |
| `pwsh ./Nodra.ps1 help` | Show command syntax and options. |

The stack includes the web application, PostgreSQL, a camera snapshot worker, and a backup service. The default installation name is `nodra-server`. The default web and SSH ports are `8788` and `2222`. The application runs from a copy of the source in a Docker volume. Restarting the stack does not deploy changes made to the source directory on the host.

## Run a separate installation with SSH

Choose unused ports and supply an OpenSSH public key. SSH is disabled on fresh installations that do not have a public key.

```powershell
pwsh ./Nodra.ps1 install -Project branch2 -WebPort 8890 -SshPort 2225 -SshPublicKey "$HOME/.ssh/id_ed25519.pub"
pwsh ./Nodra.ps1 status -Project branch2
pwsh ./Nodra.ps1 backup -Project branch2
ssh -p 2225 d.shamiri@127.0.0.1
```

Open [the separate installation](http://127.0.0.1:8890/) on the Docker host. The Compose ports bind to the host's loopback interface. The application source inside the container is at `/workspace/Nodra/Nodra_Plan_Designer`.

## Project layout

- [dist/](dist/) contains the web editor and account interface.
- [server/](server/) contains the API, database schema, access control, and snapshot worker.
- [02-tools/](02-tools/) contains the application server entry point.
- [05-container-management/](05-container-management/) contains the Docker installer and management tools.
- [01-docs/](01-docs/) contains the editor documentation.
- [04-maps/](04-maps/) contains map exports and ZIP archives.
- [Docker recovery guide](05-container-management/DOCKER.md) covers backup and recovery.
