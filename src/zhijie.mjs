// 本地创作模式。只启动麦田 Web 和 SQLite，不导入 hub.mjs 的发布调度。
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checklist, library } from './zhijie-library.mjs';
import { planner } from './zhijie-plan.mjs';
import { reviews } from './zhijie-reviews.mjs';
import { platformBridge } from './zhijie-platform.mjs';

const base = path.dirname(fileURLToPath(import.meta.url));
const root = fs.realpathSync.native(process.argv[2] || '');
if (!['作品库','04-选题库'].some(dir=>fs.existsSync(path.join(root,dir)))) throw Error('请指定包含选题库或作品库的资料目录');
if (root === path.dirname(base) || root.startsWith(path.dirname(base)+path.sep)) throw Error('请使用代码仓库外的资料目录');
const runtime = path.join(root,'.runtime','zhijie');
const state = path.join(root,'仅本地','知节工作台');
for(const dir of [runtime,state]){
  fs.mkdirSync(dir,{recursive:true});
  if(fs.realpathSync.native(dir)!==dir)throw Error('运行目录不可使用链接');
}
process.env.MAITIAN_CONFIG = path.join(runtime,'web.json');
process.env.MAITIAN_DB = path.join(runtime,'workspace.db');
if(!fs.existsSync(process.env.MAITIAN_CONFIG))fs.writeFileSync(process.env.MAITIAN_CONFIG,'{}',{flag:'wx'});
const {config}=await import('./feishu.mjs');
const port=Number(process.env.ZHIJIE_PORT??8789);
config.web={port,host:'127.0.0.1',key:randomBytes(32).toString('hex')};
const {db}=await import('./db.mjs');
const {startWeb}=await import('./web.mjs');
const desk=library(root), todos=checklist(db,state), plans=planner(db,state);
const posts=reviews(db,state);
const scan=()=>posts.attach(desk.scan());
const platform=platformBridge();
const assets = new Map([['','zhijie.html'], ...['icon-180.png','mt.css','mt.js','zhijie.css','zhijie.js','zhijie-metrics.mjs','zhijie-review-ui.mjs','zhijie-platform-ui.mjs','maitian-copy.mjs'].map(name=>[name,name])]);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.png':'image/png'};
const srv=startWeb(async (req,res,url,send,readJson)=>{
  if(!url.pathname.startsWith('/zhijie/'))return send(res,404,{error:'无此页面'});
  const endpoint=url.pathname.slice('/zhijie/'.length);
  if(req.method==='POST' && ['todo','plan','review','platform'].includes(endpoint)){
    const size=Number(req.headers['content-length']);
    if(!Number.isSafeInteger(size)||size<0||size>65536)return send(res,413,{error:'提交内容过长，请缩短后再保存'});
    req.setEncoding('utf8');
    const input=await readJson(req,65536);
    if(endpoint==='platform'){
      const result=await platform(input,scan(),desk.resolve);
      return send(res,result.error?400:200,result);
    }
    if(endpoint==='plan'||endpoint==='review'){
      const {status,...result}=(endpoint==='plan'?plans:posts).update(input,scan());
      return send(res,status,result);
    }
    const code=todos.update(input);
    if(code===409)return send(res,code,{error:'待办已在别处更新，请刷新再编辑'});
    if(code===400)return send(res,code,{error:'检查标题和分类'});
    return send(res,code,{tasks:todos.list(),warning:code===202?'已保存到数据库，但本地备份写入失败':''});
  }
  if(req.method!=='GET')return send(res,405,{error:'不支持此操作'});
  if(assets.has(endpoint)){
    const name=assets.get(endpoint);
    return send(res,200,fs.readFileSync(path.join(base,'web',name)),mime[path.extname(name)]);
  }
  if(endpoint==='library')return send(res,200,{...scan(),tasks:todos.list(),plan:plans.read()});
  if(endpoint==='asset'){
    const item=desk.resolve(url.searchParams.get('id'));
    if(!item)return send(res,404,{error:'原文件已移动，请刷新'});
    const file=fs.createReadStream(item.file);
    file.once('error',()=>res.headersSent?res.destroy():send(res,404,{error:'附件不可读'}));
    file.once('open',()=>{
      res.writeHead(200,{'content-type':item.type,'cache-control':'no-store','content-length':fs.fstatSync(file.fd).size});
      file.pipe(res);
    });
    res.once('close',()=>file.destroy());
    return;
  }
  send(res,404,{error:'无此页面'});
});
srv.once('listening',()=>{
  const address='http://127.0.0.1:'+srv.address().port+'/zhijie/';
  const session=path.join(runtime,'session.json');
  fs.writeFileSync(session,JSON.stringify({pid:process.pid,address,key:config.web.key}),{mode:0o600});
  console.log('知节工作台已就绪 '+address);
});
srv.once('error',()=>{process.exitCode=1;});
