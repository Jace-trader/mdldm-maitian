// Shared definitions for manual entry, validation and comparison.
export const formats = ['短帖','图文','视频','文章'];
export const sources = ['自然','投流','商单'];
export const windows = [1,6,24,48,72,168,720];
export const windowName = hours => +hours===0?'不足 1 小时':hours >= 168 && hours%24===0 ? hours/24+' 天' : hours+' 小时';
export function sampleHours(samples) {
  return [...new Set([...windows,...Object.keys(samples).map(Number)])].sort((a,b)=>a-b);
}
export function elapsed(at,observedAt) {
  if(!validMinute(at)||!validMinute(observedAt))return NaN;
  return Math.floor((Date.parse(observedAt+'+08:00')-Date.parse(at+'+08:00'))/3600000);
}

// Use the platform ID rather than the title or tracking parameters for matching.
export function postRef(platform,value) {
  if(!linkOf(value))return null;
  const u=new URL(value);
  if(u.protocol!=='https:'||u.port)return null;
  const host=u.hostname.replace(/^www\./,''), path=u.pathname;
  if(platform==='X'&&['x.com','twitter.com'].includes(host)){
    const m=path.match(/^\/(\w+|i\/web)\/status\/(\d+)\/?$/);
    if(m)return {id:m[2],url:'https://x.com/'+m[1]+'/status/'+m[2]};
  }
  if(platform==='小红书'&&host==='xiaohongshu.com'){
    const m=path.match(/^\/(?:explore|discovery\/item)\/([\w-]+)\/?$/);
    if(m)return {id:m[1],url:'https://www.xiaohongshu.com/explore/'+m[1]};
  }
  if(platform==='抖音'&&host==='douyin.com'){
    const m=path.match(/^\/video\/(\d+)\/?$/);
    if(m)return {id:m[1],url:'https://www.douyin.com/video/'+m[1]};
  }
  return null;
}
export const defaultFormat = platform => ({X:'短帖',小红书:'图文',抖音:'视频'})[platform] || '文章';
export const counters = {
  views:'阅读 / 播放', impressions:'曝光', likes:'点赞', comments:'评论', saves:'收藏', shares:'分享',
  follows:'新增关注', questions:'有效提问', followups:'后续交流'
};
export const labels = {...counters, depth:'深度互动率', perK:'每千浏览新增关注'};
export function score(sample, metric) {
  if (!sample) return null;
  if (metric==='depth' || metric==='perK') {
    if (!(sample.views>0)) return null;
    if (metric==='perK') return sample.follows==null ? null : sample.follows*1000/sample.views;
    const parts=[sample.comments,sample.saves,sample.shares];
    return parts.every(Number.isFinite) ? parts.reduce((sum,v)=>sum+v,0)*100/sample.views : null;
  }
  return sample[metric] ?? null;
}

// Each platform manuscript contributes once, even with several linked topics.
export function compare(works,{platform,format,source,hours,metric}) {
  const group=works.filter(w=>w.platform===platform && w.post?.active &&
    w.post.format===format && w.post.source===source);
  const rows=group.map(work=>({work,value:score(work.post.samples[hours],metric)}))
    .filter(row=>Number.isFinite(row.value)).sort((a,b)=>b.value-a.value);
  return {rows,median:sortedMedian(rows),total:group.length};
}
function sortedMedian(rows){
  const n=rows.length, i=Math.floor(n/2);
  return n ? (rows[i].value+rows[n-1-i].value)/2 : null;
}
// Keep combined topics together. Never merge unlinked issues by similar titles.
export function byTopic(rows,links){
  const groups=new Map();
  for(const row of rows){
    const issue=row.work.issue;
    const keys=[...new Set(links[issue]||[])].sort();
    const id=keys.length?JSON.stringify(keys):'issue:'+issue;
    if(!groups.has(id))groups.set(id,{keys,items:[]});
    groups.get(id).items.push(row);
  }
  return [...groups.values()].map(group=>({...group,value:sortedMedian(group.items)}))
    .sort((a,b)=>b.value-a.value);
}
export function linkOf(value) {
  if(typeof value!=='string'||!/^https?:\/\//i.test(value)||/\s/.test(value))return '';
  try {
    const u=new URL(value);
    if(u.username||u.password)return '';
    return u.href;
  } catch {return '';}
}
export function beijing(ms=Date.now()){
  return new Date(ms+8*3600000).toISOString().slice(0,16);
}
export function validMinute(at){
  if(typeof at!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at))return false;
  const ms=Date.parse(at+'+08:00');
  return Number.isFinite(ms)&&beijing(ms)===at;
}
