import fs from 'node:fs';
import path from 'node:path';
import {formats,sources,windows,counters,linkOf,validMinute,elapsed,postRef} from './web/zhijie-metrics.mjs';

const record = value => value!==null && typeof value==='object' && !Array.isArray(value);
const count = n => Number.isSafeInteger(n) && n>=0;
const reject = (error,status=400) => ({error,status});
const conflict = reject('这篇稿件或记录已发生变化，请刷新后重试',409);

function validate(post,now) {
  if (!record(post) || !/^\d+\/[^/]+$/.test(post.key) || !count(post.version) ||
      typeof post.active!=='boolean' || !record(post.samples)) return '记录格式不正确';
  if (!linkOf(post.url)) return '请填写有效的作品链接（http 或 https）';
  const start=Date.parse(post.at+'+08:00');
  if (!validMinute(post.at) || start>now) return '请选择已经发生的实际发布时间';
  if (!formats.includes(post.format) || !sources.includes(post.source)) return '请检查内容形式和分发方式';
  if (post.minutes!==null && !count(post.minutes)) return '制作分钟应为非负整数';
  for (const [hours,sample] of Object.entries(post.samples)) {
    if (!record(sample)) return '请选择观察窗口';
    if(Object.hasOwn(sample,'observedAt')){
      if(!/^(0|[1-9]\d{0,7})$/.test(hours)||String(elapsed(post.at,sample.observedAt))!==hours || !validMinute(sample.observedAt) ||
        Date.parse(sample.observedAt+'+08:00')>now)return '读取时间与发布不符，请核对时间或移除该次读数';
    }else if(!windows.map(String).includes(hours))return '请选择观察窗口';
    if (start+Number(hours)*3600000>now) return '还没到这个观察时间，请先登记发布或选择较短的窗口';
    if (!Object.keys(sample).some(k=>k!=='observedAt')) return '请填写读数或复盘笔记';
    for(const [field,value] of Object.entries(sample)){
      if(field==='observedAt')continue;
      if (field==='note'||field==='next') {
        if(typeof value!=='string'||!value.trim())return '请检查复盘笔记';
      } else if(!Object.hasOwn(counters,field)||!count(value))return '数据应为非负整数，未知请留空';
    }
  }
  return '';
}

export function reviews(db,stateDir){
  fs.mkdirSync(stateDir,{recursive:true});
  const backup=path.join(stateDir,'发布复盘.json');
  db.exec('CREATE TABLE IF NOT EXISTS zhijie_posts (work TEXT PRIMARY KEY, revision INTEGER NOT NULL, content TEXT NOT NULL)');
  const all=db.prepare('SELECT content FROM zhijie_posts ORDER BY work');
  const insert=db.prepare('INSERT INTO zhijie_posts VALUES (?,?,?)');
  const replace=db.prepare('UPDATE zhijie_posts SET revision=?, content=? WHERE work=? AND revision=?');
  const list=()=>all.all().map(row=>JSON.parse(row.content));
  if (!all.get() && fs.existsSync(backup)) {
    const items=JSON.parse(fs.readFileSync(backup,'utf8').replace(/^\uFEFF/,''));
    db.exec('BEGIN');
    try {
      for(const item of items){
        if(validate(item,Date.now()))throw Error('请检查发布复盘备份');
        insert.run(item.key,item.version,JSON.stringify(item));
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }

  function attach(library) {
    const posts=new Map(list().map(p=>[p.key,p]));
    for(const w of library.works){
      w.post=posts.get(w.key)||null;
      if(w.post?.active)w.published=true;
      posts.delete(w.key);
    }
    for(const key of posts.keys())library.issues.push(key+' · 发布记录待重连，恢复原稿后刷新');
    return library;
  }

  function update(input,library,now=Date.now()){
    if(!record(input)||typeof input.key!=='string'||!count(input.version))return reject('请选择作品');
    const work=library.works.find(w=>w.key===input.key);
    const existing=list(), old=existing.find(p=>p.key===input.key);
    if(!work||(old?.version??0)!==input.version)return conflict;
    let next;
    if(input.action==='undo'){
      if(!old?.active)return conflict;
      next={...old,active:false,version:old.version+1};
    }else if(input.action==='save'){
      if(!record(input.samples))return reject('请检查读数');
      const {key,at,format,source,minutes}=input;
      const samples={...old?.samples};
      for(const [hours,sample] of Object.entries(input.samples)){
        if(!/^(0|[1-9]\d{0,7})$/.test(hours))return reject('请选择观察窗口');
        if(sample===null)delete samples[hours];
        else samples[hours]=sample;
      }
      next={key,at,format,source,minutes:minutes??null,active:true,url:linkOf(input.url),
        version:input.version+1,samples};
      const error=validate(next,now);
      if(error)return reject(error);
      const ref=postRef(work.platform,next.url);
      const priorId=postRef(work.platform,old?.url)?.id;
      if(Object.values(samples).some(s=>s.observedAt)&&(!ref||
        (priorId&&ref.id!==priorId&&Object.values(old.samples).some(s=>s.observedAt))))
        return reject('平台读数与原帖不符，请核对作品链接');
      const same=(otherKey,url)=>otherKey!==key&&(url===next.url||
        (ref&&postRef(work.platform,url)?.id===ref.id));
      if(existing.some(p=>p.active&&same(p.key,p.url)) ||
         library.works.some(w=>!w.post?.active&&same(w.key,w.registry?.url)))
        return reject('这条链接已登记在另一篇稿件上，请核对作品',409);
    }else return reject('未知操作');
    if(old){
      if(!replace.run(next.version,JSON.stringify(next),next.key,old.version).changes)return conflict;
    }else insert.run(next.key,next.version,JSON.stringify(next));
    try{
      fs.writeFileSync(backup+'.tmp',JSON.stringify(list(),null,2),'utf8');
      fs.renameSync(backup+'.tmp',backup);
    }catch{return {status:202,post:next,warning:'已存入数据库，但本机备份写入失败'};}
    return {status:200,post:next};
  }
  return {attach,update};
}
