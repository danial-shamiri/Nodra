# Nodra Plan Designer

Nodra Plan Designer is a browser-based floor plan and equipment layout editor. Draw and measure walls, arrange furniture and network equipment, and visualize camera coverage and access point range. A sample floor is included so you can try the editor before starting your own plan.

The editor uses HTML, CSS, and JavaScript. Node.js serves the ready-to-use files in `dist`. Plans and preferences are stored in the browser for the current site address. Use the editor's backup export and import to move plans to another browser or address.

## Run on another computer with Docker

Install Git, Docker with Linux container support, Docker Compose v2, and an SSH client. On Ubuntu 24.04, use Docker Engine with the Compose plugin. On Windows, use Docker Desktop in Linux container mode. The Docker host needs access to GitHub and Docker Hub for the initial setup.

### 1. Get the project

```sh
git clone --single-branch --branch main --filter=blob:none --sparse https://github.com/danial-shamiri/Nodra.git
cd Nodra
git sparse-checkout set Nodra_Plan_Designer
cd Nodra_Plan_Designer
```

### 2. Configure SSH and create the network

Create `ssh-password.txt` next to `compose.yaml` and put your chosen SSH password on a single line. Git excludes this file. The default SSH username is `d.shamiri`. To override the username or password file, set these values in a local `.env` file:

```dotenv
NODRA_SSH_USER=myuser
NODRA_SSH_PASSWORD_FILE=./ssh-password.txt
```

Create the external bridge network once per Docker host:

```sh
docker network create --driver bridge --subnet 172.30.50.0/24 nodra-project-lan
```

If the network already exists, run `docker network inspect nodra-project-lan` and check its subnet. The service uses the fixed IP `172.30.50.101`, so run only one instance with that address on this network.

### 3. Build, run, and connect

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs -f plan-designer
```

Open [Plan Designer](http://127.0.0.1:8788/) on the Docker host. Press Ctrl+C to exit the log viewer. Connect over SSH from the Docker host with the password you set above:

```sh
ssh -p 2222 d.shamiri@127.0.0.1
```

Use your configured username if you changed it. The SSH account is a member of the container's `sudo` group. Both published ports bind to the host's loopback interface. The internal IP `172.30.50.101` is for containers on `nodra-project-lan`. On Docker Desktop for Windows, use the published ports to connect from Windows.

### 4. Edit and push from the container

After connecting over SSH, work in the checkout inside the Docker volume:

```sh
cd /workspace/Nodra/Nodra_Plan_Designer
git status
```

Refresh the browser after editing files in `dist`. Restart the service from the Docker host after editing a server script. Configure your Git identity and GitHub authentication in the container before committing and pushing:

```sh
git add -- path/to/changed-file
git diff --cached
git commit -m "Describe your change"
git push origin main
```

### 5. Stop, rebuild, or move to another host

Run the relevant command on the Docker host:

| Action | Command |
| --- | --- |
| Stop the service | `docker compose stop` |
| Start the stopped service | `docker compose start` |
| Restart after changing a server script | `docker compose restart plan-designer` |
| Remove the container and keep its workspace | `docker compose down` |
| Rebuild and start | `docker compose up -d --build` |

The `workspace` volume retains the Git checkout, uncommitted changes, and SSH host key across container replacement. Keep the same Compose project name to reuse it. The `-v` flag on `docker compose down` deletes the workspace volume.

To continue on another machine, push your changes before moving and repeat the setup above. A new volume checks out the current GitHub branch on first startup. Export and import browser plans separately.

## Run locally without Docker

From the project directory, run `node 02-tools/serve.cjs` and open [the local editor](http://127.0.0.1:8786/). See the [editor manual](01-docs/Manual.md) for controls and tools.
