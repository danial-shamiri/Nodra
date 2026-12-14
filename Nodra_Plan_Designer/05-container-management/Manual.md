# Nodra Plan Designer | Container Management Manual

## 1. Start here

Run the manager on the computer that controls Docker. Open a terminal in
`05-container-management`. Use PowerShell 7 on the Docker host. Run `pwsh ./Nodra.ps1` for the menu.

For an existing installation, check the project first:

```powershell
pwsh ./Nodra.ps1 status
pwsh ./Nodra.ps1 start
```

Open the web address printed by status (normally http://127.0.0.1:8788/).
The manager finds containers by Compose project and service labels. Use the
same Docker context and project name every time. Closing the menu leaves
running services online.

## 2. Install on a new computer

1. Start Docker in Linux container mode. Verify that `docker info` works and
   `docker compose up --help` lists `--wait`. Internet access is needed for
   the first build and dependency installation.
2. Obtain the complete Nodra_Plan_Designer directory, including hidden files.
   Keep this folder beside Dockerfile, compose.yaml, server and dist.
   Docker runs provision.sh and provision-db.sh
   internally. Do not launch the shell scripts manually.
3. Run `pwsh ./Nodra.ps1 install` once. Wait for the services to become healthy.
4. Sign in with the supplied initial credentials on a fresh installation. Set a password of at least 8 characters to continue. Existing databases retain their accounts.

Installation creates an independent database. Copying the manager or installing
on a second machine does not transfer existing plans, users or camera data.
Use start for an installed system. It does not deploy source changes.

For a separate instance with SSH, choose unused ports and supply a public key:

```powershell
pwsh ./Nodra.ps1 install -Project studio -WebPort 8890 -SshPort 2225 -SshPublicKey "$HOME/.ssh/id_ed25519.pub"
pwsh ./Nodra.ps1 status -Project studio
ssh -p 2225 d.shamiri@127.0.0.1
```

The web address in this example is http://127.0.0.1:8890/. Loopback addresses
refer to the Docker host. SSH is disabled on fresh installs without a public key.

## 3. Menu and commands

Run without arguments or use `menu` for interactive mode. Use `help` for syntax.

| Key | Command | Result |
| --- | --- | --- |
| 1 | start | Start the stack and check readiness. |
| 2 | stop | Stop all four containers and retain their volumes. |
| 3 | restart | Stop and start the stack. Expect a brief interruption. |
| 4 | status | Show container states and published ports. |
| 5 | backup | Request an immediate database dump from the backup service. |
| 6 | logs | Read recent service output. |
| 7 | Exit | Close the menu; no service changes. |
| 8 | install | Provision a new installation. |

## 4. Parameters

| Option | Default | Usage |
| --- | --- | --- |
| -Project | nodra-server | 1–48 lowercase letters, digits, underscores or hyphens. Start with a letter or digit. |
| -Timeout | 180 | Readiness timeout in seconds, 15–1800. |
| -SourcePath | Parent of this folder | Full project root for install. Quote paths containing spaces. |
| -WebPort | 8788 | Web port for install, 1–65535. |
| -SshPort | 2222 | SSH port for install, 1–65535. Choose a different port from the web port. |
| -SshPublicKey | None | Public key file (.pub) for install. Never supply the private key. |
| -Service | all | Filter logs: all, db, plan-designer, snapshot-worker or backup. |
| -Tail | 80 | Recent log lines per service, 1–10000. |
| -Follow | Off | Stream logs until Ctrl+C. |

## 5. Diagnostics and backups

```powershell
pwsh ./Nodra.ps1 logs -Service plan-designer -Tail 50
pwsh ./Nodra.ps1 logs -Service snapshot-worker -Follow
pwsh ./Nodra.ps1 backup
pwsh ./Nodra.ps1 logs -Service backup -Tail 20
```

The db service runs PostgreSQL, plan-designer serves the website and API,
snapshot-worker captures camera frames, and backup writes database dumps
to the volume mounted at /backups. A dump on the same host does not protect
against host loss. Preserve the workspace, database, keys and backup volumes.
Keep a separate secure copy of dumps and keys before moving hosts.

| Symptom | Next step |
| --- | --- |
| No containers found | Check Docker context and -Project before running install. |
| Missing source file | Point -SourcePath to the complete project root, one level above this folder. |
| Port already allocated | Choose unused ports before a new installation. |
| Startup timed out | Check status and db logs. If initialization is still progressing, retry start with -Timeout 300. |
| SSH unavailable | Verify the installation used a public key and the client has its matching private key. |
