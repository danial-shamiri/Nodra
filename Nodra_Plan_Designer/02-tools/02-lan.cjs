const {networkInterfaces}=require('node:os');
const {spawn}=require('node:child_process');
const {join}=require('node:path');
const addresses=[...new Set(Object.values(networkInterfaces()).flat().filter(a=>a.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map(a=>a.address))];
const host=process.argv[2]||addresses[0];
const port=process.argv[3]||'8787';
if(!addresses.includes(host)||!/^\d+$/.test(port)||Number(port)<1||Number(port)>65535){
 console.error('Supply a local private IPv4 address and a port (1-65535).');
 console.error('Available addresses: '+(addresses.join(', ')||'none'));
 process.exit(1);
}
console.log('LAN address: http://'+host+':'+port+'/');
console.log('Other devices must be on the same reachable network. Allow Node.js on Private networks if Windows Firewall asks.');
console.log('Available private addresses: '+addresses.join(', '));
const child=spawn(process.execPath,[join(__dirname,'serve.cjs'),'--open'],{stdio:'inherit',env:{...process.env,EITC_PREVIEW_HOST:host,EITC_PREVIEW_PORT:port}});
child.on('error',error=>{console.error(error.message);process.exitCode=1});
child.on('exit',code=>{process.exitCode=code??0});
