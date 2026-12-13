# Install on Windows

Use the Python environment selected by Start-Nodra.cmd. From the project directory run:

    .\.venv\Scripts\python.exe -m pip install -r 01-server\requirements-db.txt

For disconnected installs, prepare wheels on a connected Windows host of the same architecture and Python version with pip download -r 01-server/requirements-db.txt -d wheels. Transfer the reviewed directory and install with --no-index --find-links wheels. The normal launcher supplies the local PostgreSQL cluster. This release adds no container or public service.

Before production restart, confirm the service Windows identity and persistent data path, verify an independent database backup on a disposable instance, and have an authorized administrator present with an Authenticator device and secure storage for recovery codes. Have a second administrator available. Restrict DATA, database backups and key exports with Windows ACLs.

During the maintenance window start one application process. The schema initializer takes an advisory lock, creates and checks a custom-format dump before upgrading an existing pre-MFA PostgreSQL database, and stops on backup failure. Existing accounts enroll at next login. Enroll the administrators first, export the keyring, and test restore and login in isolation before closing the window. Rollback details appear in MFA_RECOVERY.md.
