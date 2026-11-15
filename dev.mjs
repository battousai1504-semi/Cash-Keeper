import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdir,stat} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {Readable} from 'node:stream';
import {authRequest} from './server/index.js';
import {localDatabase} from './server/local-db.js';

const root = resolve(process.env.SOTIEU_PUBLIC || '.');
const port = Number(process.env.SOTIEU_PORT || 4173);
const hostname = '127.0.0.1';
const publicFiles = new Set(['index.html','style.css','app.js','auth.js','views.js','data.js','finance.js','ocr.js',
  'demo.js','xlsx.js','sw.js','manifest.webmanifest']);
const contentTypes = {
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json',
  '.gz':'application/gzip'
};
try {process.loadEnvFile();} catch(error) {if (error.code !== 'ENOENT') throw error;}
const databasePath = process.env.SOTIEU_DB || '.local/accounts.sqlite';
if (databasePath !== ':memory:') await mkdir(resolve(databasePath,'..'),{recursive:true});
const env = {...process.env,DB:localDatabase(databasePath)};
const server = createServer(async (request,response) => {
  try {
    const host = request.headers.host;
    if (!host || !['127.0.0.1','localhost'].includes(new URL('http://'+host).hostname)) {
      response.writeHead(400).end('Chỉ dùng máy chủ thử nghiệm từ chính máy tính này.');
      return;
    }
    const url = new URL(request.url,'http://'+host);
    if (url.pathname.startsWith('/api/auth/')) {
      const method = request.method || 'GET';
      const apiRequest = new Request(url,{method,headers:request.headers,
        ...(!['GET','HEAD'].includes(method) ? {body:Readable.toWeb(request),duplex:'half'} : {})});
      const result = await authRequest(apiRequest,env);
      response.writeHead(result.status,Object.fromEntries(result.headers.entries()));
      if (result.body) Readable.fromWeb(result.body).pipe(response);
      else response.end();
      return;
    }
    const name = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname).slice(1);
    const path = resolve(root,name);
    const mime = contentTypes[extname(path)];
    const allowed = publicFiles.has(name) || /^(icons|ocr-assets)\/[a-z0-9._-]+$/i.test(name);
    if (!allowed || !path.startsWith(root+sep) || !mime || !(await stat(path)).isFile()) throw new Error();
    response.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
    createReadStream(path).pipe(response);
  } catch {
    response.writeHead(404).end('Không tìm thấy.');
  }
});
server.listen(port,hostname,()=>console.log(`Sổ Tiêu: http://localhost:${port}/`));
