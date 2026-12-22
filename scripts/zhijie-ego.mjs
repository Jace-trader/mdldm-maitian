// Ego Lite handles the signed-in page. Never submit, schedule, or access cookies.
import {collectXhsVideos} from '../src/account-xhs.mjs';
import {collectDouyinVideos} from '../src/account-douyin.mjs';
import {xCounts} from '../src/metric-count.mjs';
import {postRef} from '../src/web/zhijie-metrics.mjs';

const editors={
  X:{url:'https://x.com/compose/post',body:'[data-testid="tweetTextarea_0"][contenteditable="true"]'},
  小红书:{url:'https://creator.xiaohongshu.com/publish/publish?source=official&target=image',
    file:'input[type=file][accept*="image"],input[type=file][accept*=".jpg"]',
    title:'input[placeholder*="标题"]',body:'.tiptap[contenteditable="true"],.ql-editor[contenteditable="true"]'},
  抖音:{url:'https://creator.douyin.com/creator-micro/content/upload',
    file:'input[type=file][accept*="video"],input[type=file][accept*=".mp4"]',
    title:'input[placeholder*="标题"]',body:'.zone-container[contenteditable="true"],[data-placeholder*="描述"][contenteditable="true"]'}
};

async function check(page,url){
  const current=new URL(await page.url()), expected=new URL(url);
  if(current.origin!==expected.origin||/\/(login|passport)(\/|$)/.test(current.pathname))throw Error('login');
}

export async function fillDraft(page,{platform,title,text,files}) {
  const {url,file,body,title:heading}=editors[platform];
  await page.goto(url);
  async function ready(selector){
    await page.waitForSelector(selector,{state:'attached',timeout:12000});
    await check(page,url);
    await page.snapshot();
    const empty=await page.evaluate(sel=>{
      const els=document.querySelectorAll(sel);
      if(els.length!==1)return false;
      const e=els[0];
      return !e.disabled&&!e.readOnly&&!e.files?.length&&!(e.value??e.innerText??'').trim();
    },selector);
    if(!empty)throw Error('occupied');
  }
  if(file){
    await ready(file);
    await page.setInputFiles(file,files);
  }
  const pairs=heading?[[heading,title],[body,text]]:[[body,text]];
  for(const [selector,value] of pairs){
    await ready(selector);
    await page.fill(selector,value);
  }
  await check(page,url);
  const ok=await page.evaluate(fields=>{
    const clean=v=>v.replace(/\s+/g,' ').trim();
    return fields.every(([s,v])=>{
      const e=document.querySelector(s);
      return e&&clean(e.value??e.innerText??'')===clean(v);
    });
  },pairs);
  if(!ok)throw Error('mismatch');
  return {filled:true};
}

export async function readRecent(page,platform,ref) {
  if(platform==='X'){
    await page.goto(ref.url);
    const selector='article a[href$="/status/'+ref.id+'"] time';
    await page.waitForSelector(selector,{timeout:14000});
    if(postRef('X',await page.url())?.id!==ref.id)throw Error('wrong post');
    const result=await page.evaluate(id=>{
      for(const article of document.querySelectorAll('article')){
        const time=article.querySelector('time');
        if(!time?.closest('a')?.pathname.endsWith('/status/'+id))continue;
        const label=article.querySelector('[role=group][aria-label]')?.getAttribute('aria-label');
        return {label,publishedAt:time.dateTime};
      }
    },ref.id);
    if(!result?.publishedAt)throw Error('not found');
    return [{...ref,...xCounts(result.label||''),publishedAt:result.publishedAt}];
  }
  const io={
    async withTab(url,read){
      await page.goto(url);
      await check(page,url);
      return read(url);
    },
    async evaluate(url,expr){
      await check(page,url);
      return page.evaluate(expr);
    },
    sleep:ms=>page.waitForTimeout(ms)
  };
  const collect=platform==='小红书'?collectXhsVideos:collectDouyinVideos;
  return collect(io,{recentOnly:true});
}

export async function perform(page,job) {
  try{
    if(job.action==='fill')return await fillDraft(page,job);
    return {rows:await readRecent(page,job.platform,job.ref)};
  }catch{
    return {error:job.action==='fill'?
      '未能确认填写完成。请在 Ego Lite 检查登录、已有草稿和上传情况，可复制文案继续。':
      '未读到作品。请在 Ego Lite 检查登录、账号和页面内容，或手动登记。'};
  }
}
