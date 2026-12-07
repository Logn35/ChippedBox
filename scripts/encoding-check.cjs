// Fails if source text contains UTF-8 read as Latin-1/CP1252 (e.g. "Ã—" for "×", "â€“" for "–").
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..'),dirs=['web/src','web/ui-gallery.html','web/index.html','runtime','../tests/web-ui-shell','../docs','../AGENTS.md'];
const bad=/Ã[\u0080-¿—–‘’“”•…]|â€|Â[ -¿]/;const hits=[];
const walk=p=>{const s=fs.statSync(p);if(s.isDirectory()){for(const f of fs.readdirSync(p))walk(path.join(p,f));return;}
 if(!/\.(ts|tsx|css|cjs|js|html|json|md)$/.test(p)||p.includes('archive'))return;fs.readFileSync(p,'utf8').split('\n').forEach((l,i)=>{if(bad.test(l))hits.push(path.relative(root,p)+':'+(i+1))});};
for(const d of dirs){const p=path.join(root,d);if(fs.existsSync(p))walk(p);}
if(hits.length){console.error('Mis-encoded text:\n'+hits.join('\n'));process.exit(1);}console.log('Encoding check passed.');
