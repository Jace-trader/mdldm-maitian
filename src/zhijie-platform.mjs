import {execFile} from 'node:child_process';
import {homedir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {beijing,postRef} from './web/zhijie-metrics.mjs';

const exe=path.join(homedir(),'.local','share','ego','active_version_dir','ego-browser.exe');
const script=new URL('../scripts/zhijie-ego.mjs',import.meta.url).href;
const fail=error=>({error});

// Keep drafts off the command line, disk and server logs. No shell or platform-supplied code.
export function egoRound(source){
  return new Promise((resolve,reject)=>{
    // Ego Lite for Windows sends console.log to stderr on some releases.
    const child=execFile(exe,['nodejs'],{windowsHide:true,timeout:75000,maxBuffer:1024*1024},
      (err,out,diagnostics)=>err?reject(err):resolve(out+'\n'+diagnostics));
    child.stdin.on('error',reject);
    child.stdin.end(source,'utf8');
  });
}

export async function runEgo(job,run=egoRound){
  const name='zhijie-'+randomUUID();
  const data=Buffer.from(JSON.stringify(job)).toString('base64');
  const out=await run("const {perform}=await import("+JSON.stringify(script)+");\n"+
    "const space=await createTaskSpace('"+name+"');\n"+
    "const result=await perform(space.page('p1'),JSON.parse(Buffer.from('"+data+"','base64').toString()));\n"+
    "console.log('ZJ_RESULT '+JSON.stringify(result));");
  const line=out.split(/\r?\n/).find(s=>s.startsWith('ZJ_RESULT '));
  if(!line)throw Error('No browser result');
  const result=JSON.parse(line.slice(10));
  const keep=job.action==='fill'||result.error?['p1']:[];
  await run("const t=await useTaskSpace('"+name+"');await t.finish({keep:"+JSON.stringify(keep)+"});");
  return result;
}

export function makeJob(input,w,resolve) {
  const {platform}=w;
  if(!['抖音','小红书','X'].includes(platform))return fail('暂不支持该平台');
  if(input.action==='read'){
    const ref=postRef(platform,input.url);
    if(!ref&&(input.url||platform==='X'))return fail(platform==='X'?'请先粘贴 X 帖子的完整链接':'请使用作品完整链接，或清空链接后从近期作品中选择');
    return {action:'read',platform,ref};
  }
  if(input.action!=='fill'||w.published)return fail('仅未登记发布的稿件可填写草稿');
  const {text,title,ids}=input;
  if(typeof text!=='string'||!text.trim()||typeof title!=='string'||(platform!=='X'&&!title.trim()))
    return fail('请检查草稿的标题和正文');
  const selected=w.attachments.filter(a=>a.publishable&&Array.isArray(ids)&&ids.includes(a.id));
  if(!Array.isArray(ids)||selected.length!==ids.length||
    (platform==='X'?ids.length!==0:platform==='抖音'?ids.length!==1:!ids.length))
    return fail('发布素材有变动，请重新打开稿件核对');
  const files=selected.map(a=>resolve(a.id)?.file);
  if(files.some(f=>!f))return fail('附件不可用，请刷新再试');
  return {action:'fill',platform,title:title.trim(),text:text.trim(),files};
}

export function readings(platform,rows,ref,now=Date.now()){
  const items=[];
  for(const row of rows){
    const found=postRef(platform,row.url);
    if(!found||found.id!==row.id||(ref&&ref.id!==row.id))continue;
    const ms=Date.parse(row.publishedAt);
    if(ms>now)continue;
    const values={};
    for(const k of ['views','likes','comments','favorites','shares']){
      const v=row[k];
      if(Number.isSafeInteger(v)&&v>=0)
        values[k==='favorites'?'saves':k==='views'&&platform==='X'?'impressions':k]=v;
    }
    items.push({title:String(row.title||row.id).slice(0,100),url:found.url,
      at:Number.isFinite(ms)?beijing(ms):'',values});
  }
  if(!items.length)return fail(ref?'近期列表未找到这个作品 ID。请核对账号和链接，或手动登记。':'没有读到近期已发布作品，请检查登录状态或手动登记。');
  return {items,observedAt:beijing(now),matched:!!ref};
}

export function platformBridge(run=runEgo) {
  let busy=false;
  return async (input,library,resolve)=>{
    if(busy)return fail('正在操作 Ego Lite，请等待当前操作完成');
    const w=library.works.find(v=>v.key===input?.key);
    if(!w)return fail('请重新选择稿件');
    const job=makeJob(input,w,resolve);
    if(job.error)return job;
    busy=true;
    try{
      const result=await run(job);
      if(result.error||job.action==='fill')return result;
      return readings(w.platform,result.rows,job.ref);
    }catch{
      return fail('未能确认操作结果，请先检查 Ego Lite 中的页面和登录状态，避免重复上传。');
    }finally{busy=false;}
  };
}
