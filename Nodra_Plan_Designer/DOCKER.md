# Nodra Plan Designer in Docker

From the Nodra_Plan_Designer directory, create ssh-password.txt with a single line containing your chosen SSH password. Keep this file local. Optionally set NODRA_SSH_USER and NODRA_SSH_PASSWORD_FILE in an untracked .env.

Run these once on a new Docker host:

    docker network create --driver bridge --subnet 172.30.50.0/24 nodra-project-lan
    docker compose up -d --build

Open http://127.0.0.1:8788/ and connect with:

    ssh -p 2222 d.shamiri@127.0.0.1

If you chose a different username, use it in the SSH command. Edit and commit files in /workspace/Nodra/Nodra_Plan_Designer. Configure your GitHub authentication in your SSH session before pushing. The Docker volume retains the Git checkout and SSH host key across container replacement. Use docker compose down without -v to retain the volume. Reserve 172.30.50.101 for one instance on the network.
