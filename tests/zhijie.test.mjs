import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { library, checklist } from '../src/zhijie-library.mjs';
import { planner } from '../src/zhijie-plan.mjs';
import { reviews } from '../src/zhijie-reviews.mjs';
import { byTopic, compare, score, elapsed, postRef, sampleHours } from '../src/web/zhijie-metrics.mjs';
import { makeJob, platformBridge, readings, runEgo } from '../src/zhijie-platform.mjs';
import { fillDraft, readRecent } from '../scripts/zhijie-ego.mjs';
import { xCounts } from '../src/metric-count.mjs';
import { splitTopics } from '../src/web/maitian-copy.mjs';

function fixture(t) {
  const tmp = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(tmp,'zhijie-'));
  t.after(()=>{
    assert.equal(path.dirname(root),tmp);
    assert.match(path.basename(root),/^zhijie-\w+$/);
    fs.rmSync(root,{recursive:true,maxRetries:3});
  });
  const write=(rel,value)=>{
    const file=path.join(root,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value));
    return file;
  };
  fs.mkdirSync(path.join(root,'04-选题库'));
  fs.mkdirSync(path.join(root,'作品库'));
  return {root,write};
}

test('按批次保留同号与同来源，坏批次隔离，刷新后读到原文件改动',t=>{
  const {root,write}=fixture(t);
  const topic={id:'01',title:'题一',sources:['a'],scores:[1,2,3,4,5,6,7]};
  for(const batch of ['2025-01-01','2025-01-01-02']){
    const dir='04-选题库/'+batch;
    write(dir+'/候选.json',[topic,{...topic,id:'02',title:'题二'}]);
    write(dir+'/来源.json',{a:{title:'样本',url:'https://example.org/a'}});
  }
  const lib=library(root);
  const first=lib.scan();
  assert.deepEqual(lib.scan(),first);
  assert.deepEqual(first.issues,[]);
  assert.equal(first.topics.length,4);
  assert.equal(first.topics[0].key,'2025-01-01-02/01');
  assert.equal(first.topics[0].score,28);
  assert.equal(new Set(first.topics.map(x=>x.key)).size,4);
  assert.ok(first.topics.every(x=>x.sources[0].url==='https://example.org/a'));
  write('04-选题库/2025-01-01/候选.json','{');
  write('04-选题库/2025-01-01-02/来源.json',{a:{title:'样本',url:'file:///example'}});
  const next=lib.scan();
  assert.equal(next.topics.length,2);
  assert.equal(next.topics[0].sources[0].url,'');
  assert.match(next.issues.join(' '),/候选.json/);
  assert.match(next.issues.join(' '),/链接/);
});

test('只计有正文的版本，登记需时间与链接，附件仅按索引读取并复核链接',t=>{
  const {root,write}=fixture(t);
  const dir='作品库/001-演示/';
  write(dir+'选题.json',{topic:'示例',items:['抖音','X','../其他','抖音'].map(platform=>({platform}))});
  const body=write(dir+'抖音.md','示例正文');
  const image=write(dir+'分镜图/01.png','image');
  write(dir+'分镜图/other.html','ignore');
  write('作品库/content-registry.md','| 01 · 抖音 | https://example.org |');
  const lib=library(root);
  const first=lib.scan();
  assert.equal(first.works.length,1);
  assert.equal(first.works[0].published,false);
  assert.equal(first.works[0].attachments.length,1);
  assert.match(first.issues.join(' '),/X.md/);
  assert.match(first.issues.join(' '),/平台无效或重复/);
  const id=first.works[0].attachments[0].id;
  assert.equal(lib.resolve(id).file,image);
  assert.equal(lib.resolve('../other'),null);
  fs.linkSync(image,path.join(root,'copy.png'));
  assert.equal(lib.resolve(id),null);
  write('作品库/content-registry.md','| 01 · 抖音 | 2025-01-01 https://example.org |');
  assert.equal(lib.scan().works[0].published,true);
  assert.equal(fs.readFileSync(body,'utf8'),'示例正文');
  write(dir+'抖音.md',' ');
  assert.equal(lib.scan().works.length,0);
  assert.equal(lib.resolve(first.works[0].manuscript.id),null);
});

test('待办新增、修改、完成、恢复、并发冲突和备份恢复',t=>{
  const {root}=fixture(t);
  const db=new DatabaseSync(':memory:');
  const todos=checklist(db,root);
  assert.equal(todos.update({title:'',lane:'近期',done:false}),400);
  assert.equal(todos.update({title:'示例',lane:'近期',done:false}),200);
  const old=todos.list()[0];
  assert.equal(todos.update({...old,title:'改稿',lane:'待决定',done:true}),200);
  assert.equal(todos.update(old),409);
  assert.equal(todos.list()[0].done,true);
  assert.equal(todos.update({...todos.list()[0],done:false}),200);
  assert.equal(todos.list()[0].lane,'待决定');
  const recovered=new DatabaseSync(':memory:');
  assert.deepEqual(checklist(recovered,root).list(),todos.list());
  recovered.close();
  db.close();
});

test('同号选题独立标记，多对多关联，单平台改期、撤销和重建备份',t=>{
  const {root}=fixture(t);
  const db=new DatabaseSync(':memory:');
  const plans=planner(db,root);
  const a='2025-01-01/01', b='2025-01-01-02/01';
  const desk={topics:[{key:a},{key:b}],works:['001/X','001/抖音','002/X'].map(key=>({key,issue:key.split('/')[0]}))};
  const write=change=>plans.update({version:plans.read().version,...change},desk);
  for(const mark of ['想讲','备用','太技术','没兴趣','']) {
    assert.equal(write({action:'mark',topic:a,mark}).status,200);
    assert.equal(plans.read().marks[a],mark||undefined);
    assert.equal(plans.read().marks[b],undefined);
  }
  const x='2028-02-29T00:00', douyin='2028-03-01T20:00';
  const save={action:'issue',issue:'001',topics:[a,b,a],times:{'001/X':x,'001/抖音':douyin}};
  assert.equal(write(save).status,200);
  assert.equal(write({action:'issue',issue:'002',topics:[b],times:{}}).status,200);
  assert.deepEqual(plans.read().links,{'001':[a,b],'002':[b]});
  assert.equal(write({...save,topics:[a],times:{'001/X':'2028-03-01T14:15'}}).status,200);
  assert.deepEqual(plans.read().times,{'001/X':'2028-03-01T14:15','001/抖音':douyin});
  assert.equal(write({...save,topics:[],times:{'001/X':''}}).status,200);
  assert.deepEqual(plans.read().times,{'001/抖音':douyin});
  assert.deepEqual(plans.read().links,{'002':[b]});
  const fresh=new DatabaseSync(':memory:');
  assert.deepEqual(planner(fresh,root).read(),plans.read());
  fresh.close();db.close();
});

test('过期版本、越期、坏日期、已发布和缺稿不生成部分计划，断链保留并可解除',t=>{
  const {root}=fixture(t);
  const db=new DatabaseSync(':memory:');
  const plans=planner(db,root);
  const key='2025-01-01/01', at='2027-02-28T23:59';
  const desk={topics:[{key}],works:[{key:'001/X',issue:'001'},{key:'001/抖音',issue:'001',published:true}]};
  const change={version:0,action:'issue',issue:'001',topics:[key],times:{'001/X':at}};
  for(const [k,v,status] of [['002/X',at,400],['001/X','2027-02-29T13:00',400],
    ['001/X','2027-02-28T24:00',400],['001/抖音',at,409],['001/未知',at,409]]){
    assert.equal(plans.update({...change,times:{...change.times,[k]:v}},desk).status,status);
    assert.deepEqual(plans.read(),{version:0,marks:{},links:{},times:{}});
  }
  assert.equal(plans.update(change,desk).status,200);
  assert.equal(plans.update({...change,topics:[]},desk).status,409);
  desk.works=[];desk.topics=[];
  assert.equal(plans.update({...change,version:1},desk).status,409);
  assert.deepEqual(plans.read().links,{'001':[key]});
  assert.equal(plans.update({...change,version:1,topics:[],times:{'001/X':''}},desk).status,200);
  assert.deepEqual(plans.read(),{version:2,marks:{},links:{},times:{}});
  db.close();
});

const entry={action:'save',key:'001/X',version:0,at:'2025-01-02T09:30',url:'https://example.org/post/1',
  format:'短帖',source:'自然',minutes:31,samples:{24:{views:200,likes:0,comments:10,follows:3}}};

test('复盘按窗口更新，空值与零分开，撤回可恢复，备份重建后仍可追溯',t=>{
  const {root,write}=fixture(t);
  const dir='作品库/001-测试/';
  write(dir+'选题.json',{items:[{platform:'X'},{platform:'抖音'}]});
  write(dir+'X.md','正文');write(dir+'抖音.md','视频');
  const db=new DatabaseSync(':memory:'), posts=reviews(db,root), desk=library(root);
  const scan=()=>posts.attach(desk.scan());
  const submit=change=>posts.update({...entry,...change},scan());
  assert.equal(submit({}).status,200);
  assert.deepEqual(scan().works.map(w=>w.published),[true,false]);
  assert.equal(submit({}).status,409);
  assert.equal(submit({key:'001/抖音'}).status,409);
  const result=submit({version:1,samples:{24:{views:210,likes:0},72:{views:730,note:'反馈'}}});
  assert.equal(result.post.samples[24].views,210);
  assert.equal(result.post.samples[24].likes,0);
  assert.equal(result.post.samples[24].comments,undefined);
  assert.equal(result.post.samples[72].views,730);
  assert.equal(submit({action:'undo',version:2}).status,200);
  assert.equal(scan().works[0].published,false);
  const restored=submit({version:3,samples:{}});
  assert.deepEqual(restored.post.samples,result.post.samples);
  const db2=new DatabaseSync(':memory:');
  assert.deepEqual(reviews(db2,root).attach(desk.scan()).works[0].post,restored.post);
  db2.close();
  assert.deepEqual(submit({version:4,samples:{72:null}}).post.samples,{24:{views:210,likes:0}});
  write(dir+'X.md','');
  assert.match(scan().issues.join(','),/发布记录待重连/);
  write(dir+'X.md','恢复');
  assert.equal(scan().works[0].post.samples[24].views,210);
  db.close();
});

test('拒绝未来发布、未满观察窗口、无效链接与无效指标，旧登记表保留日期粒度',t=>{
  const {root,write}=fixture(t);
  write('作品库/001-演示/选题.json',{items:[{platform:'X'}]});
  write('作品库/001-演示/X.md','稿件');
  write('作品库/content-registry.md',[
    '| 选题 | 英文短帖 | 抖音 |','| --- | --- | --- |','| 01 · 示例选题 | [正文](./001-演示/X.md) | |','',
    '| 选题与平台 | 发布日期和链接 | 观察窗口 | 制作分钟 |','| --- | --- | --- | --- |',
    '| 01 · X | 2025年1月2日 [查看](https://example.org/legacy) | | 32 |'].join('\n'));
  const desk=library(root).scan(), db=new DatabaseSync(':memory:'), posts=reviews(db,root);
  const now=Date.parse('2025-01-03T01:30:00Z');
  assert.deepEqual(desk.issues,[]);
  assert.deepEqual(desk.works[0].registry,{at:'2025-01-02',url:'https://example.org/legacy',minutes:32});
  for(const change of [{at:'2025-01-03T09:31',samples:{}},{at:'2025-02-30T10:00'},{at:'2025-01-02T09:31'},
      {url:'file:///example'},{url:'javascript:alert(1)'},{url:'https://a:b@example.org'},{url:''},
      {samples:{24:{views:-1}}},{samples:{24:{views:1.25}}},{samples:{24:{likes:'0'}}},{samples:{10:{likes:2}}}])
    assert.equal(posts.update({...entry,...change},desk,now).status,400);
  assert.equal(posts.update(entry,desk,now).status,200);
  assert.equal(posts.attach(desk).works[0].post.url,entry.url);
  db.close();
});

test('同平台、类型、分发和时长内按稿比较，多个选题合看，同一选题的多稿取中位数',()=>{
  assert.equal(score({views:100,comments:0,shares:4},'depth'),null);
  assert.equal(score({views:0,follows:2},'perK'),null);
  assert.equal(score({views:100,comments:0,saves:0,shares:0},'depth'),0);
  assert.equal(score({views:200,comments:3,saves:5,shares:4},'depth'),6);
  assert.equal(score({views:200,follows:3},'perK'),15);
  const works=[100,200,300,400,500,600,700,800,900].map((v,i)=>({
    platform:i===4?'抖音':'X',issue:String(i),
    post:{active:i!==7,source:i===5?'商单':'自然',format:i===6?'视频':'短帖',samples:i===8?{72:{views:v}}:{24:{views:v},72:{views:v*10}}}
  }));
  const result=compare(works,{platform:'X',format:'短帖',source:'自然',hours:24,metric:'views'});
  assert.equal(result.total,5);
  assert.equal(result.median,250);
  assert.deepEqual(result.rows.map(r=>r.value),[400,300,200,100]);
  const groups=byTopic(result.rows,{0:['a','b'],1:['b','a'],2:['a'],3:['a']});
  assert.deepEqual(groups.map(g=>[g.keys,g.value]),[[['a'],350],[['a','b'],150]]);
  assert.equal(byTopic(result.rows,{}).length,4);
});

test('本机服务隔离发布接口并校验来源，重启保留待办、排期、实发记录和读数', {timeout:20000},async t=>{
  const {root,write}=fixture(t);
  write('作品库/001-test/选题.json',{items:[{platform:'X'}]});
  write('作品库/001-test/X.md','only local');
  async function run(fn){
    const child=spawn(process.execPath,[fileURLToPath(new URL('../src/zhijie.mjs',import.meta.url)),root],
      {windowsHide:true,env:{...process.env,ZHIJIE_PORT:'0'}});
    const exit=once(child,'exit');
    try {
      await Promise.race([once(child.stdout,'data'),exit.then(()=>{throw Error('service exited');})]);
      const {address,key}=JSON.parse(fs.readFileSync(path.join(root,'.runtime','zhijie','session.json'),'utf8'));
      assert.equal((await fetch(address+'library')).status,401);
      const login=await fetch(address+'open?key='+key,{redirect:'manual'});
      assert.equal(login.status,303);
      const cookie=login.headers.get('set-cookie').split(';')[0];
      const get=async route=>fetch(new URL(route,address),{headers:{cookie}});
      const post=async origin=>fetch(address+'todo',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},
        body:JSON.stringify({title:'测试事项',lane:'近期',done:false})});
      const plan=async origin=>fetch(address+'plan',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},
        body:JSON.stringify({action:'issue',version:0,topics:[],issue:'001',times:{'001/X':'2028-02-01T14:05'}})});
      const review=async origin=>fetch(address+'review',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},
        body:JSON.stringify(entry)});
      const platform=origin=>fetch(address+'platform',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},
        body:JSON.stringify({key:'001/X',action:'read',url:'https://example.org/status/1'})});
      await fn(get,post,new URL(address).origin,plan,review,platform);
    }finally{
      child.kill();
      await exit;
    }
  }
  await run(async(get,post,origin,plan,review,platform)=>{
    assert.equal((await platform('https://example.org')).status,403);
    assert.equal((await platform(origin)).status,400);
    assert.equal((await get('/api/overview')).status,404);
    assert.equal((await get('asset?id=unknown')).status,404);
    const data=await (await get('library')).json();
    assert.equal(await (await get('asset?id='+data.works[0].manuscript.id)).text(),'only local');
    assert.equal((await post('https://example.org')).status,403);
    assert.equal((await post(origin)).status,200);
    assert.equal((await plan('https://example.org')).status,403);
    assert.equal((await plan(origin)).status,200);
    assert.equal((await plan(origin)).status,409);
    assert.equal((await review('https://example.org')).status,403);
    assert.equal((await review(origin)).status,200);
    assert.equal((await review(origin)).status,409);
  });
  await run(async get=>{
    const data=await (await get('library')).json();
    assert.deepEqual(data.tasks.map(t=>t.title),['测试事项']);
    assert.deepEqual(data.plan.times,{'001/X':'2028-02-01T14:05'});
    assert.equal(data.works[0].published,true);
    assert.deepEqual(data.works[0].post.samples,entry.samples);
    assert.equal(data.works[0].post.at,entry.at);
    const temp=new DatabaseSync(':memory:');
    const guard=planner(temp,root);
    assert.equal(guard.update({version:0,action:'issue',issue:'001',topics:[],times:{'001/X':'2028-01-01T12:30'}},data).status,409);
    temp.close();
  });
  const db=new DatabaseSync(path.join(root,'.runtime','zhijie','workspace.db'),{readOnly:true});
  assert.equal(db.prepare('SELECT count(*) n FROM tasks').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM episodes').get().n,0);
  db.close();
  assert.equal(fs.readdirSync(root,{recursive:true}).some(f=>path.basename(f)==='publish.json'),false);
  assert.equal(fs.readFileSync(path.join(root,'作品库','001-test','X.md'),'utf8'),'only local');
});

test('发布只选编号图文和成片，按资料顺序，不接收任意路径、演示或已发稿',t=>{
  const {root,write}=fixture(t),dir='作品库/003-样例/';
  write(dir+'选题.json',{items:[{platform:'小红书'},{platform:'抖音'}]});
  for(const file of ['小红书.md','抖音.md','分镜图/01.png','演示/01.png','演示/测试.mp4',
    '图文/02-正文.png','图文/01-封面.jpg','图文/03-预览.png','六页预览.png','成片.mp4','抖音字幕.srt'])write(dir+file,'test');
  const desk=library(root),[xhs,dy]=desk.scan().works;
  const input={action:'fill',text:'正文',title:'标题'};
  const job=(w,ids=w.attachments.filter(a=>a.publishable).map(a=>a.id).reverse())=>makeJob({...input,ids},w,desk.resolve);
  assert.deepEqual(job(xhs).files.map(f=>path.basename(f)),['01-封面.jpg','02-正文.png']);
  assert.deepEqual(job(dy).files.map(f=>path.basename(f)),['成片.mp4']);
  assert.ok(job({...dy,published:true}).error);
  assert.ok(job(dy,[xhs.attachments[0].id]).error);
  assert.ok(job(xhs,['../../video.mp4']).error);
  assert.deepEqual(splitTopics('正文\n\n#甲 #乙'),{body:'正文',topics:['甲','乙']});
});

test('按 ID 读取 X，精确域名，保留未知和真实零',()=>{
  const ref=postRef('X','https://twitter.com/name/status/123?s=20');
  assert.deepEqual(ref,{id:'123',url:'https://x.com/name/status/123'});
  for(const value of ['https://x.com.evil.org/a/status/1','https://a@x.com/a/status/1','http://x.com/a/status/1','file:///etc','https://x.com:8080/a/status/1'])
    assert.equal(postRef('X',value),null);
  const counts=xCounts('0 replies, 22 likes, 1.5K views, 2 bookmarks');
  assert.equal(xCounts('1.2万 次查看，3 条回复，4 次转帖').views,12000);
  const row={...ref,...counts,publishedAt:'2025-01-02T01:30:04Z'};
  const result=readings('X',[row],ref,Date.parse('2025-01-03T13:42:00Z'));
  assert.deepEqual(result.items[0].values,{comments:0,likes:22,impressions:1500,saves:2});
  assert.equal(result.items[0].at,'2025-01-02T09:30');
  assert.equal(elapsed(result.items[0].at,result.observedAt),36);
  assert.ok(readings('X',[row],{id:'124'}).error);
});

test('实际观察时刻可保存、回读和比较，未满一小时可用，不能错记到昨天',t=>{
  const {root}=fixture(t), db=new DatabaseSync(':memory:'), posts=reviews(db,root);
  t.after(()=>db.close());
  const data={works:[{key:entry.key,platform:'X'},{key:'002/X',platform:'X'}]};
  const url='https://x.com/test/status/111';
  const input={...entry,url,samples:{0:{observedAt:'2025-01-02T09:33',likes:0},36:{observedAt:'2025-01-03T21:35',likes:5,note:'原笔记'}}};
  const now=Date.parse('2025-01-03T21:40:00+08:00');
  for(const observedAt of ['2025-01-03T21:50','2025-01-03T20:58','bad'])
    assert.equal(posts.update({...input,samples:{36:{observedAt,likes:5}}},data,now).status,400);
  assert.equal(posts.update(input,data,now).status,200);
  assert.equal(posts.update({...input,key:'002/X',url:url+'?s=21'},data,now).status,409);
  const works=posts.attach(data).works;
  assert.deepEqual(sampleHours(works[0].post.samples),[0,1,6,24,36,48,72,168,720]);
  assert.equal(compare(works,{...entry,platform:'X',hours:36,metric:'likes'}).median,5);
});

test('采集只读首屏，审核项不返回，同名作品不靠标题匹配',async()=>{
  let visits=0;
  const page={url:async()=>page.current,goto:async u=>page.current=u,evaluate:async expr=>{
    visits++;
    assert.ok(!expr.includes('next.click()'));
    return {cards:['a','b','c'].map(id=>({id,title:'同名',time:'2025-01-01 12:04',unpublished:id==='c',stats:['1.2万','0','2','3','—']}))};
  }};
  const rows=await readRecent(page,'小红书');
  assert.equal(visits,1);
  assert.equal(rows.length,2);
  const item=readings('小红书',rows,postRef('小红书','https://www.xiaohongshu.com/discovery/item/b')).items[0];
  assert.equal(item.url,'https://www.xiaohongshu.com/explore/b');
  assert.deepEqual(item.values,{views:12000,comments:0,likes:2,saves:3});
  page.evaluate=async()=>({signature:'1',videos:[{id:'1'}]});
  assert.deepEqual(await readRecent(page,'抖音'),[{id:'1'}]);
});

test('填写只进入空编辑器，跨域跳转、非空草稿即停，无法点击发布',async()=>{
  const calls=[];
  const page={url:async()=>page.current,goto:async u=>page.current=u,waitForSelector:async()=>{},snapshot:async()=>{},
    evaluate:async()=>true,fill:async(s,v)=>calls.push(v),setInputFiles:async(s,v)=>calls.push(v)};
  const input={platform:'抖音',files:['test.mp4'],title:'标题',text:'简介'};
  assert.deepEqual(await fillDraft(page,input),{filled:true});
  assert.deepEqual(calls,[input.files,input.title,input.text]);
  page.evaluate=async()=>false;
  await assert.rejects(fillDraft(page,input),/occupied/);
  page.url=async()=>'https://example.org/';
  await assert.rejects(fillDraft(page,input),/login/);
  assert.equal(calls.length,3);
});

test('并发操作拒绝重复运行，草稿作为数据传递，完成后保留填写页',async()=>{
  const job={action:'fill',key:'001/X',title:'',text:"测试');throw Error('bad')//",ids:[]};
  const data={works:[{key:job.key,platform:'X',attachments:[]}]};
  const calls=[];
  const bridge=platformBridge(j=>runEgo(j,async source=>{
    calls.push(source);
    return 'ZJ_RESULT {"filled":true}\n';
  }));
  const result=bridge(job,data);
  assert.ok((await bridge(job,data)).error);
  assert.equal((await result).filled,true);
  assert.equal(calls.length,2);
  assert.ok(!calls[0].includes(job.text));
  assert.match(calls[1],/keep:\["p1"\]/);
});
