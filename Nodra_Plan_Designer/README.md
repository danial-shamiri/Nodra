# Nodra Plan Designer

Nodra Plan Designer is a browser-based floor plan and equipment layout editor. Draw and measure walls, arrange furniture and network equipment, and visualize camera coverage and access point range. A sample floor is included so you can try the editor before starting your own plan.

This checkout runs as a Docker service backed by PostgreSQL 16. The server owns plans, preferences, camera configuration and JPEG snapshots. Access is managed using users, groups, roles and resource scopes. See [DOCKER.md](DOCKER.md) for operation, migration and recovery.

The source checkout is mounted at /workspace/Nodra/Nodra_Plan_Designer. The API is in server/api.cjs, initialization and plan revisions in server/plans.cjs, schema in server/schema.sql, access control in server/auth.cjs and server/db.cjs, and periodic capture in server/worker.cjs. The browser loads the account and management UI from dist/02-scripts/08-account.js.

The previous Windows-only preview launchers do not provision this database. Open http://127.0.0.1:8788/ after starting the Docker stack.
