import {spawnSync,spawn} from 'node:child_process';
const build=spawnSync(process.execPath,['scripts/build-wasm.mjs'],{stdio:'inherit',timeout:180000});
if(build.error) throw build.error;
if(build.status) process.exit(build.status);
const child=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1'],{stdio:'inherit',cwd:process.cwd()+'/web'});
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{child.kill();process.exit();});
child.on('exit',code=>process.exit(code||0));
