const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2];const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.wasm':'application/wasm','.json':'application/json'};
http.createServer((req,res)=>{let u=decodeURIComponent(req.url.split('?')[0]);
 if(u.startsWith('/api')){
   // minimal answers
   if(u==='/api/caches'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({downloaded:{bytes:5000000,files:20},colorized:{own:{bytes:80000000,files:300,books:4},hostPainted:{bytes:0,files:0,books:0}},puzzles:{own:{bytes:1200,files:2,books:1},hostSent:{}},panels:{own:{bytes:900000,files:10},hostSent:{}},indexes:{own:{bytes:3000,files:3},hostSent:{}}}));}
   res.writeHead(404,{'content-type':'application/json'});return res.end('{"error":"none"}');}
 if(u==='/')u='/index.html';const f=path.join(root,u);
 fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end('no');}res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});res.end(d);});
}).listen(8765,'127.0.0.1',()=>console.log('up'));
