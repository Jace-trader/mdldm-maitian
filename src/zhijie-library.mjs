import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { beijing, linkOf, validMinute } from './web/zhijie-metrics.mjs';

const text = v => typeof v === 'string' ? v.trim() : '';
const array = v => Array.isArray(v) ? v : [];
const validPart = s => text(s) && !/[\\/:*?"<>|\x00-\x1f]/.test(s) && !/[. ]$/.test(s);
const digest = s => createHash('sha256').update(s).digest('hex');
const types = { '.md':'text/plain; charset=utf-8', '.srt':'text/plain; charset=utf-8',
  '.png':'image/png', '.webp':'image/webp', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.mp4':'video/mp4' };

// Only server-discovered records can issue attachment IDs. Never resolve a client path.
function safe(root, rel) {
  let file = root;
  for (const part of rel.split('/')) {
    if (!validPart(part)) throw Error('路径不合法');
    file = path.join(file,part);
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink() || (st.isFile() && st.nlink !== 1)) throw Error('不读取链接文件');
  }
  if (fs.realpathSync.native(file) !== file) throw Error('路径发生变化');
  return file;
}

export function library(folder) {
  const root = fs.realpathSync.native(folder);
  let index = new Map();
  function scan() {
    const files = new Map(), issues = [], topics = [], works = [], batches = [];
    const fail = (rel, msg) => issues.push(rel+' · '+msg);
    function read(rel, optional=false) {
      try { return fs.readFileSync(safe(root,rel),'utf8').replace(/^\uFEFF/,''); }
      catch(e) { if (!optional || e.code !== 'ENOENT') fail(rel,'文件缺失、不可读或为链接'); return ''; }
    }
    function json(rel) {
      const raw=read(rel);
      try { return JSON.parse(raw); }
      catch { fail(rel,'需要有效的 JSON'); return null; }
    }
    function list(rel, optional=false) {
      try { return fs.readdirSync(safe(root,rel)).sort((a,b)=>b.localeCompare(a,'zh-CN',{numeric:true})); }
      catch(e) { if (!optional || e.code !== 'ENOENT') fail(rel,'无法读取目录'); return []; }
    }
    function asset(rel) {
      const type = types[path.extname(rel).toLowerCase()];
      if (!type) return null;
      try {
        const st=fs.statSync(safe(root,rel));
        if (!st.isFile()) return null;
        const id=digest(rel);
        files.set(id,{rel,type});
        return { id, name:path.basename(rel),type };
      } catch(e) { if (e.code !== 'ENOENT') fail(rel,'附件不可读'); return null; }
    }
    for (const batch of list('04-选题库').filter(n=>/^\d{4}-\d{2}-\d{2}(?:-\d+)?$/.test(n))) {
      const dir='04-选题库/'+batch;
      const rows=json(dir+'/候选.json'), refs=json(dir+'/来源.json');
      if (!Array.isArray(rows)) {fail(dir,'候选应为列表');continue;}
      const old = new Map();
      for (const line of read(dir+'/历史索引.md',true).split(/\r?\n/)) {
        const m=line.match(/^\|([^|]+)\|\[([^\]]+)\]/);
        if (m) old.set(m[1],m[2]);
      }
      batches.push(batch);
      const seen=new Set();
      for(const t of rows) {
        const no=String(t?.id??'');
        if (!/^\d+$/.test(no)|| !text(t?.title)||seen.has(no)) {fail(dir,'编号或标题缺失、重复 '+no);continue;}
        seen.add(no);
        const sources=[];
        for(const key of array(t.sources)){
          const r=Object.hasOwn(refs??{},key) && refs[key];
          if (!text(r?.title)) {fail(dir+'/'+no,'缺少来源 '+key);continue;}
          let url='';
          try { const u=new URL(r.url); if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)url=u.href; } catch {}
          if(!url)fail(dir+'/'+no,'来源链接缺失或无效 '+key);
          sources.push({title:r.title,url,metric:text(r.metric),date:text(r.date),seen:text(r.seen)});
        }
        const scores=array(t.scores);
        const score=scores.length===7&&scores.every(Number.isFinite)?scores.reduce((a,b)=>a+b,0):null;
        const row={key:batch+'/'+no,batch,no,score,scores,sources,history:array(t.history).map(k=>[k,old.get(k)||'']),
          card:asset(dir+'/选题卡/'+no+'.md')};
        for(const k of ['title','column','theme','platform','stage','window','insight','evidence','plan','caveat','question','relation'])row[k]=text(t[k]);
        row.minutes=Number.isFinite(t.minutes)?t.minutes:null;
        topics.push(row);
      }
    }
    const published=new Map();
    let registryTable=true; // Older standalone rows may have no heading.
    for(const line of read('作品库/content-registry.md',true).split(/\r?\n/)){
      const cells=line.split('|'), match=cells[1]?.trim().match(/^(\d+)\s*·\s*(.+)$/);
      if(!line.trim()){registryTable=true;continue;}
      if(!match){
        if(cells[1]?.trim()&&!/^:?-+:?$/.test(cells[1].trim()))
          registryTable=/发布/.test(cells[2]||'')&&/平台/.test(cells[1]);
        continue;
      }
      if(!registryTable||!cells[2]?.trim())continue;
      const cell=cells[2];
      const url=linkOf(cell.match(/https?:\/\/[^\s)<>]+/i)?.[0]);
      const date=cell.replace(/https?:\/\/\S+/ig,'').match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T]+(\d{1,2}):(\d{2}))?/);
      const day=date&&[date[1],date[2].padStart(2,'0'),date[3].padStart(2,'0')].join('-');
      const at=date?.[4]?day+'T'+date[4].padStart(2,'0')+':'+date[5]:day;
      if(!url||!day||!validMinute(at.length===10?at+'T00:00':at)||at>beijing()){
        fail('作品库/content-registry.md',match[0]+' 发布日期或链接待核对');continue;
      }
      const minutes=cells[4]?.trim();
      published.set(Number(match[1])+'/'+match[2],{at,url,minutes:/^\d+$/.test(minutes)?Number(minutes):null});
    }
    const numbers=new Set();
    for(const name of list('作品库').filter(n=>/^\d+-.+/.test(n))){
      const issue=name.split('-')[0], dir='作品库/'+name, data=json(dir+'/选题.json');
      if (!Array.isArray(data?.items)) {fail(dir,'缺少平台列表');continue;}
      if (numbers.has(Number(issue))) {fail(dir,'期号重复，请核对');continue;}
      numbers.add(Number(issue));
      const seen=new Set();
      for (const item of data.items) {
        const platform=text(item?.platform);
        if(!validPart(platform)||seen.has(platform)){fail(dir,'平台无效或重复 '+platform);continue;}
        seen.add(platform);
        const file=dir+'/'+platform+'.md';
        if (!read(file,true).trim()) {fail(file,'无正文，未计入');continue;}
        const manuscript=asset(file);
        if(!manuscript) continue;
        const attachments=[];
        const add=(rel,publishable=false)=>{
          const a=asset(dir+'/'+rel);
          if(a)attachments.push(publishable?{...a,publishable:true}:a);
        };
        if(platform==='抖音'){
          add('成片.mp4',true);
          ['分镜.md','抖音字幕.srt','分镜预览.png'].forEach(f=>add(f));
          for(const f of list(dir+'/分镜图',true).reverse())add('分镜图/'+f);
        }
        if(platform==='小红书'){
          add('六页预览.png');
          for(const f of list(dir+'/图文',true).reverse())add('图文/'+f,/^\d+.*\.(png|jpe?g|webp)$/i.test(f)&&!/预览|演示|测试|样张/.test(f));
        }
        if(['抖音','小红书'].includes(platform))for(const f of list(dir+'/演示',true).reverse()){
          if(platform==='抖音'?/\.(mp4|srt)$/i.test(f):/^\d+.*\.(png|jpe?g|webp)$/i.test(f))add('演示/'+f);
        }
        works.push({key:issue+'/'+platform,issue,platform,title:text(item.title)||text(data.topic)||name,
          topic:text(data.topic),angle:text(item.angle),brief:text(data.brief),tags:array(data.tags).map(text),file,manuscript,attachments,
          registry:published.get(Number(issue)+'/'+platform)||null,published:published.has(Number(issue)+'/'+platform)});
      }
    }
    const avatar=asset('个人主页/assets/cat.webp');
    const guides=['02-IP运营策略/X首月30条.md','05-数据与复盘/复盘方法.md','04-选题库/多平台采集.md',
      '04-选题库/选题规则.md','作品库/content-registry.md'].map(asset).filter(Boolean);
    index=files;
    return {topics,batches,works,issues,avatar,guides};
  }
  return { scan, resolve(id) {
    const a=index.get(id);
    if(!a)return null;
    try {return {file:safe(root,a.rel),type:a.type};}catch{return null;}
  }};
}

export function checklist(db, stateDir) {
  fs.mkdirSync(stateDir,{recursive:true});
  const backup=path.join(stateDir,'待办.json');
  db.exec('CREATE TABLE IF NOT EXISTS zhijie_todo (id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT, lane TEXT, done INTEGER, version INTEGER, links TEXT)');
  const add=db.prepare('INSERT INTO zhijie_todo VALUES (?,?,?,?,?,?,?)');
  const list=()=>db.prepare('SELECT * FROM zhijie_todo ORDER BY rowid').all().map(x=>({...x,done:!!x.done,links:JSON.parse(x.links)}));
  if(!db.prepare('SELECT 1 FROM zhijie_todo LIMIT 1').get() && fs.existsSync(backup)){
    const rows=JSON.parse(fs.readFileSync(backup,'utf8').replace(/^\uFEFF/,''));
    db.exec('BEGIN');
    try {
      for(const row of rows)add.run(row.id,row.title,row.note,row.lane,+row.done,row.version,JSON.stringify(row.links||[]));
      db.exec('COMMIT');
    } catch(e){db.exec('ROLLBACK');throw e;}
  }
  function update(row) {
    if(!text(row?.title)||!['近期','待决定','暂缓'].includes(row.lane)||typeof row.done!=='boolean')return 400;
    const args=[text(row.title),text(row.note),row.lane,+row.done];
    if(row.id){
      if(typeof row.id!=='string'||!Number.isInteger(row.version))return 400;
      if (!db.prepare('UPDATE zhijie_todo SET title=?,note=?,lane=?,done=?,version=version+1 WHERE id=? AND version=?')
        .run(...args,row.id,row.version).changes)return 409;
    } else add.run(randomUUID(),...args,1,'[]');
    try {
      fs.writeFileSync(backup+'.tmp',JSON.stringify(list(),null,2),'utf8');
      fs.renameSync(backup+'.tmp',backup);
    } catch {return 202;}
    return 200;
  }
  return {list,update};
}
