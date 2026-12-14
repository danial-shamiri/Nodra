const fs = require('node:fs');
const { pool, transaction } = require('./db.cjs');
const { provisionAdmin } = require('./auth.cjs');

async function main() {
  const credentials = JSON.parse(fs.readFileSync(0, 'utf8'));
  const created = await transaction(client => provisionAdmin(client, credentials));
  console.log(created ? 'Administrator provisioned.' : 'Existing accounts preserved.');
}

main().catch(error => {
  console.error(error.status ? error.message : 'Administrator provisioning failed.');
  process.exitCode = 1;
}).finally(() => pool.end());
