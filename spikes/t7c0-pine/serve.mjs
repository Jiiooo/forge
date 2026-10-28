import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const types={'.html':'text/html','.json':'application/json','.pine':'text/plain'};
http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(u.startsWith('/scripts/')?'.':'out',u);
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);return s.end()}
 s.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(s)}).listen(8012,'127.0.0.1');
