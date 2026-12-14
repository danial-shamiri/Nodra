require('../server/plans.cjs').initialize().then(()=>require('./01-preview.cjs')).catch(error=>{
 console.error('Database initialization failed:',error.code||error.name);
 process.exit(1);
});
