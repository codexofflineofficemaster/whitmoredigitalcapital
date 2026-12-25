import {randomBytes} from 'node:crypto';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {existsSync,mkdirSync,lstatSync,statSync,readFileSync,writeFileSync} from 'node:fs';
import express from 'express';
const email=process.argv[2]?.trim().toLowerCase();
const port=Number(process.argv[3]||4317);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Choose a local port from 1024 to 65535.');
const origin='http://127.0.0.1:'+port;
const dir=join(homedir(),'.whitmore-sandbox');
process.umask(0o077);
mkdirSync(dir,{recursive:true,mode:0o700});
const info=lstatSync(dir);
if(!info.isDirectory()||(info.mode&0o077)||info.uid!==process.getuid())throw Error('A private sandbox directory is required.');
const file=join(dir,'sandbox.db'),keys=join(dir,'keys.json');
// The shell may belong to a production host. Never follow linked data files.
for(const candidate of [file,file+'-wal',file+'-shm',file+'-journal',keys]){
  const entry=lstatSync(candidate,{throwIfNoEntry:false});
  if(entry&&(!entry.isFile()||entry.nlink!==1||entry.uid!==process.getuid()))throw Error('Unsafe sandbox file.');
}
if(process.env.DB_FILE){
  const active=statSync(process.env.DB_FILE,{throwIfNoEntry:false}),local=statSync(file,{throwIfNoEntry:false});
  if(resolve(process.env.DB_FILE)===file||(active&&local&&active.dev===local.dev&&active.ino===local.ino))
    throw Error('The host database must be separate from sandbox.db.');
}
if(!existsSync(keys)){
  if(existsSync(file))throw Error('Missing sandbox keys. Restore the original keys.');
  writeFileSync(keys,JSON.stringify([randomBytes(32).toString('hex'),randomBytes(32).toString('hex')]),{flag:'wx',mode:0o600});
}
const [appKey,kycKey]=JSON.parse(readFileSync(keys,'utf8'));
if(![appKey,kycKey].every(k=>/^[a-f0-9]{64}$/.test(k))||appKey===kycKey)throw Error('Invalid sandbox keys.');
// Keep deployment variables, .env and production jobs out of this process.
process.chdir(dir);
if(existsSync('.env'))throw Error('Remove .env from the sandbox data directory.');
for(const name of Object.keys(process.env))if(!['HOME','PATH','LANG','TZ'].includes(name))delete process.env[name];
Object.assign(process.env,{NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),SITE_URL:origin,
  DATA_DIR:dir,DB_FILE:file,APP_SECRET:appKey,WHITMORE_SANDBOX:'1',WHITMORE_KYC_ENABLED:'1',WHITMORE_KYC_KEY:kycKey});
const {app}=await import('../src/app.js');
const {one,run,now}=await import('../src/db.js');
const {invite}=await import('../src/admin.js');
if(!one('SELECT id FROM admins LIMIT 1')||one('SELECT id FROM admins WHERE password IS NULL AND email=?',email||'')){
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email||''))throw Error('Enter the first administrator email after the script name.');
  const admin=one('SELECT id FROM admins WHERE email=?',email);
  const id=admin?.id??Number(run("INSERT INTO admins(email,name,role,created) VALUES(?,'Sandbox administrator','super',?)",email,now()).lastInsertRowid);
  console.log('Private administrator setup link',invite(id));
}
const local=express();
local.use((req,res,next)=>{
  if(req.headers.host!=='127.0.0.1:'+port)return res.sendStatus(403);
  if(req.method==='POST'&&['/register','/account/verify'].includes(req.path)){
    const before=one('SELECT coalesce(max(id),0) n FROM outbox').n;
    res.on('finish',()=>{
      const message=one('SELECT html FROM outbox WHERE id>? ORDER BY id DESC LIMIT 1',before);
      const path=message?.html.match(/\/verify\?t=[a-zA-Z0-9_-]+/)?.[0];
      if(path)console.log('Local email confirmation',origin+path);
    });
  }
  next();
});
local.use(app);
local.listen(port,'127.0.0.1',()=>console.log('Sandbox ready',origin+'/admin/login',origin+'/register'));
