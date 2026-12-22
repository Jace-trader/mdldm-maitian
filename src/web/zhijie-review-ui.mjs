import {formats,sources,sampleHours,windowName,defaultFormat,counters,labels,compare,byTopic,beijing,score,elapsed,postRef} from './zhijie-metrics.mjs';
import {supported,platformAction} from './zhijie-platform-ui.mjs';

export const actual = w => w.post?.active ? w.post : w.registry;
const formatValue = (v,key) => v==null?'—':v.toLocaleString('zh-CN',{maximumFractionDigits:2})+(key==='depth'?'%':'');
const options = (items,current,label=v=>v) => items.map(value=>
  '<option value="'+esc(value)+'" '+(String(value)===String(current)?'selected':'')+'>'+esc(label(value))+'</option>').join('');
const choose = (name,items,current,label) => '<select aria-label="'+name+'" name="'+name+'">'+options(items,current,label)+'</select>';
const timestamp = at => at.replace('T',' ');
const original = post => '<a class="original" target="_blank" rel="noreferrer noopener" href="'+esc(post.url)+'">查看原帖 ↗</a>';
export const recordButton = w => '<button type="button" class="recordbtn" data-review="'+esc(w.key)+'">'+
  (w.post?.active?'记录数据':w.registry?'补全记录':'登记发布')+'</button>';

export function reviewPanel({view,library,platform,commit}){
  const dialog=$('#reviewer'), form=$('#reviewform');
  let filter, listFilter='', listPlatform='', busy=false, grouped=true;
  const primaryMetric=p=>p==='X'?'impressions':'views';
  function defaults(w) {
    const post=w?.post?.active?w.post:null;
    const hours=Number(Object.keys(post?.samples||{}).at(-1)||24);
    const platform=w?.platform||'抖音';
    return {platform,format:post?.format||defaultFormat(platform),source:post?.source||'自然',
      hours,metric:primaryMetric(platform)};
  }
  function topicButtons(w){
    const data=library(), keys=data.plan.links[w.issue]||[];
    if(!keys.length)return '<button class="linktopic" data-plan="'+esc(w.issue)+'">关联选题</button>';
    return keys.map(key=>{
      const t=data.topics.find(t=>t.key===key);
      return t?'<button class="linktopic" data-topic="'+esc(key)+'">'+esc(t.title)+'</button>':'<small>待重连 '+esc(key)+'</small>';
    }).join('');
  }
  function insights(works,platforms){
    const {rows,median,total}=compare(works,filter);
    const key=filter.metric, n=rows.length;
    const metricName=k=>k==='views'?(filter.format==='视频'?'播放量':'阅读量'):labels[k];
    const title=metricName(key);
    const caption=key==='depth'?'（评论 + 收藏 + 分享）÷ 阅读或播放':key==='perK'?'新增关注 ÷ 阅读或播放 × 1,000':'同一篇在同一窗口只计一次';
    const windows=sampleHours(Object.assign({},...works.filter(w=>w.post?.active&&w.platform===filter.platform).map(w=>w.post.samples)));
    if(!windows.includes(filter.hours))filter.hours=24;
    const controls=choose('汇总方式',['按选题','按稿件'],grouped?'按选题':'按稿件')+
      choose('对比平台',platforms,filter.platform)+choose('内容形式',formats,filter.format)+
      choose('分发方式',sources,filter.source)+choose('观察窗口',windows,filter.hours,windowName)+
      choose('对比指标',Object.keys(labels),key,metricName);
    let note='还没有可比数据';
    if(n<3&&n>0)note='仅 '+n+' 篇有读数，样本不足，先观察。';
    if(n>=3){
      const high=rows.filter(r=>r.value===rows[0].value);
      note=high.length===n?'当前样本读数相同。':(high.length===1?'第 '+high[0].work.issue+' 期':high.length+' 篇并列')+'在这组稿件中'+title+'最高，选题影响仍待验证。';
    }
    const empty=works.some(w=>w.post?.active)?
      (total?'这一组有 '+total+' 篇稿件。请补充所选窗口的读数，或切换指标。':'请切换平台、内容形式或分发方式。'):
      '在下方选择已发布的稿件，登记时间和链接，再填入平台读数。';
    const groups=byTopic(rows,library().plan.links);
    if(grouped&&n>=3){
      const count=groups[0].items.length;
      note=groups.length===1?'只有一组选题，暂时无法横向比较。':
        count<3?'首位仅有 '+count+' 篇稿件，需更多样本验证。':'各组选题按中位数排列，表现差异仍需验证。';
    }
    const ranked=grouped?groups.map(({items,value,keys})=>{
      const w=items[0].work;
      const width=groups[0].value?value/groups[0].value*100:0;
      const topic=keys.length?topicButtons(w):'<strong>'+esc(w.topic||w.title)+'</strong>'+topicButtons(w);
      const details=items.map(({work,value})=>'<button class="samplelink" data-review="'+esc(work.key)+'" data-hours="'+filter.hours+'">第 '+esc(work.issue)+' 期　'+formatValue(value,key)+'</button>').join('');
      return '<div class="topicstat"><div><small>'+(keys.length?(keys.length===1?'关联选题':'合并选题'):'本期主题 · 未关联')+'　·　'+items.length+' 篇</small>'+
        '<div class="topicrefs">'+topic+'</div><div class="topicrefs">'+details+'</div></div>'+
        '<div class="measure"><div><span>'+title+'中位数</span><b>'+formatValue(value,key)+'</b></div>'+
        '<div class="track"><i style="width:'+width+'%"></i></div></div></div>';
    }).join(''):rows.map(({work:w,value})=>{
      const sample=w.post.samples[filter.hours];
      const width=rows[0].value?value/rows[0].value*100:0;
      const context=[['views',metricName('views')],['depth','深度互动率'],['follows','新增关注']].filter(([id])=>id!==key)
        .map(([id,l])=>l+' '+formatValue(score(sample,id),id)).join('　');
      return '<div class="rankrow"><div class="ranktitle"><button class="plain" data-work="'+esc(w.key)+'">'+
        '<small>第 '+esc(w.issue)+' 期　'+esc(timestamp(w.post.at))+'</small><strong>'+esc(w.title)+'</strong></button>'+
        '<div class="topicrefs">'+topicButtons(w)+'</div></div>'+
        '<div class="measure"><div><span>'+esc(title)+'</span><b>'+formatValue(value,key)+'</b></div>'+
        '<div class="track"><i style="width:'+width+'%"></i></div><small>'+esc(context)+'</small></div>'+
        '<button class="reading" data-review="'+esc(w.key)+'" data-hours="'+filter.hours+'">查看读数</button>'+
        (sample.note||sample.next?'<div class="insightnote">'+(sample.note?'<span>观察　'+esc(sample.note)+'</span>':'')+
          (sample.next?'<span>下次　'+esc(sample.next)+'</span>':'')+'</div>':'')+'</div>';
    }).join('');
    return '<section class="panel insight"><div class="sectionhead"><h2>选题表现</h2><div class="reviewfilters">'+controls+'</div></div>'+
      (n?'<div class="summaryline"><strong>'+title+'中位数　'+formatValue(median,key)+'</strong><span>'+n+' / '+total+' 篇有读数</span><span>'+esc(note)+'</span></div>'+ranked:
        '<div class="nodata"><span aria-hidden="true"><i></i><i></i><i></i></span><strong>'+note+'</strong><small>'+empty+'</small></div>')+
      '<small class="criterion">'+caption+'　·　平台读数按发布后已满的整小时分组。'+(grouped?'同一组选题取稿件中位数，多选题合并计算。点期号查看读数。':'每篇稿件只统计一次，缺失值不参与比较。')+'</small></section>';
  }

  function ledger(works,platforms){
    const list=works.filter(w=>(!listPlatform||w.platform===listPlatform)&&
      (!listFilter||(listFilter==='已发布'?w.published:listFilter==='待登记'?!w.published:w.published&&!Object.keys(w.post?.samples||{}).length)));
    const lines=list.sort((a,b)=>(actual(b)?.at||'').localeCompare(actual(a)?.at||'')).map(w=>{
      const post=actual(w);
      const samples=Object.keys(post?.samples||{}).map(h=>windowName(Number(h)));
      return '<div class="ledgerrow">'+platform(w.platform)+'<button class="plain" data-work="'+esc(w.key)+'"><strong>'+esc(w.title)+'</strong>'+
        '<small>第 '+esc(w.issue)+' 期　'+(post?esc(timestamp(post.at))+(w.post?.active?'':' · 旧登记表'):
        library().plan.times[w.key]?'拟发 '+esc(timestamp(library().plan.times[w.key])):'未排期')+'</small></button>'+
        '<div class="ledgerstatus">'+(post?original(post)+'<small>'+esc(samples.join(' · ')||'待读数')+'</small>':'<small>待登记</small>')+'</div>'+recordButton(w)+'</div>';
    }).join('');
    return '<section class="panel ledger"><div class="sectionhead"><h2>发布记录</h2><div class="reviewfilters">'+
      choose('记录平台',['',...platforms],listPlatform,v=>v||'全部平台')+choose('记录状态',['','待登记','已发布','待读数'],listFilter,v=>v||'全部状态')+
      '</div></div>'+(lines||'<div class="empty">没有符合条件的稿件</div>')+'</section>';
  }
  function render(){
    const {works}=library(), published=works.filter(w=>w.published), platforms=[...new Set(works.map(w=>w.platform))];
    if(!platforms.includes(filter?.platform))filter=defaults(published.find(w=>w.post?.active)||works[0]);
    if(!platforms.includes(listPlatform))listPlatform='';
    const count=published.filter(w=>Object.keys(w.post?.samples||{}).length).length;
    view.innerHTML='<div class="intro"><div><h1>数据复盘</h1><p>按同平台、同形式、同分发方式和同一观察窗口比较。</p></div>'+
      '<div class="stats"><span><b>'+published.length+'</b> 已发布</span><span><b>'+count+'</b> 有读数</span><span><b>'+(works.length-published.length)+'</b> 待登记</span></div></div>'+
      (works.length?insights(works,platforms)+ledger(works,platforms):'<div class="panel empty">请先在作品库添加稿件</div>');
    const fields={'对比平台':'platform','内容形式':'format','分发方式':'source','观察窗口':'hours','对比指标':'metric'};
    for(const field of view.querySelectorAll('select'))field.onchange=()=>{
      const k=fields[field.name],v=field.value;
      if(field.name==='汇总方式')grouped=v==='按选题';
      else if(k==='platform'){
        const match=works.find(w=>w.platform===v&&w.post?.active);
        filter={...defaults(match||{platform:v}),hours:filter.hours};
      }else if(k)filter[k]=k==='hours'?Number(v):v;
      else if(field.name==='记录平台')listPlatform=v;
      else listFilter=v;
      render();
    };
  }
  function edit(w,selected) {
    if(!w||busy)return;
    const post=w.post||w.registry;
    const at=post?.at?.length===16?post.at:'';
    const draft={...w.post?.samples};
    const updates={};
    let boundId=postRef(w.platform,post?.url)?.id;
    const prior=Object.keys(draft);
    let hours=String(selected||prior.at(-1)||'');
    const format=post?.format||defaultFormat(w.platform);
    const originalAt=w.registry?.at;
    form.innerHTML='<div class="sectionhead"><h2>'+(w.post?.active?'发布与复盘':'登记发布')+'</h2><button type="button" id="reviewclose" aria-label="关闭复盘">×</button></div>'+
      '<div class="posttitle">'+platform(w.platform)+'<span>第 '+esc(w.issue)+' 期</span><strong>'+esc(w.title)+'</strong></div>'+
      (w.post&&!w.post.active?'<small>上次登记已撤回。保存将恢复这条记录及保留的读数。</small>':'')+
      (!w.post&&originalAt?'<small>旧登记表已有 '+esc(timestamp(originalAt))+' 的记录，请核对实际时间。</small>':'')+
      '<div class="postfields"><label>实际发布时间（北京）<input type="datetime-local" name="at" required max="'+beijing()+'" value="'+esc(at)+'"></label>'+
      '<label>实际发布链接<input type="url" name="url" required placeholder="https://…" value="'+esc(post?.url||'')+'"></label></div>'+
      (supported(w)?'<div class="readbar"><button type="button" class="recordbtn" id="pull">从'+esc(w.platform)+'读取</button><small role="status">'+
        (w.platform==='X'?'粘贴原帖链接后读取发布时间和互动数据。':'通过 Ego Lite 读取近期作品，已有链接按作品 ID 匹配。')+'</small></div><div id="matches"></div>':'')+
      '<div class="smallfields"><label>内容形式'+choose('稿件形式',formats,format)+'</label><label>分发方式'+choose('稿件分发',sources,post?.source||'自然')+
      '</label><label>制作分钟<input type="number" name="minutes" min="0" step="1" placeholder="选填" value="'+esc(post?.minutes??'')+'"></label></div>'+
      '<div class="samplehead"><h3>累计读数</h3><select aria-label="读数窗口" id="window"></select></div>'+
      '<div id="samplefields"></div><p role="alert"></p>'+
      '<div class="reviewactions">'+(w.post?.active?'<button type="button" id="undo">撤回登记</button>':'')+
      '<button type="button" id="backreview">取消</button><button class="primary" id="savereview">保存记录</button></div>';
    const f=name=>form.elements.namedItem(name);
    const slot=$('#window'), sampleFields=$('#samplefields'), alert=form.querySelector('[role=alert]');
    function showSample(){
      slot.innerHTML=options(['',...sampleHours(draft).map(String)],hours,h=>h?'发布后 '+windowName(h)+(draft[h]?' · 已填':''):'暂不填读数');
      alert.textContent='';
      if(!hours){
        sampleFields.innerHTML='<small>可以先登记发布。之后选择发布后多久的累计数据，未提供的指标请留空。</small>';
        return;
      }
      const item=draft[hours]||{};
      const label=k=>k==='views'?(f('稿件形式').value==='视频'?'播放量':'阅读量'):counters[k];
      sampleFields.innerHTML='<div class="readtime"></div><div class="readings">'+
        Object.keys(counters).map(k=>'<label>'+label(k)+'<input type="number" min="0" step="1" name="'+k+'" data-reading="'+k+'" placeholder="—" value="'+esc(item[k]??'')+'"></label>').join('')+'</div>'+
        '<small>缺失留空，实际为零请填 0。有效提问指同行提出具体问题，后续交流含再次讨论或互测。</small>'+
        '<div class="postfields"><label>观察与反例<textarea rows="2" data-reading="note" placeholder="匿名记录有价值的反馈">'+esc(item.note||'')+'</textarea></label>'+
        '<label>下次只改一处<textarea rows="2" data-reading="next" placeholder="想验证什么？">'+esc(item.next||'')+'</textarea></label></div>'+
        (draft[hours]?'<button type="button" class="removeobservation">移除此窗口读数</button>':'');
      updateTime();
      const remove=sampleFields.querySelector('.removeobservation');
      if(remove)remove.onclick=()=>{
        if(!confirm('保存后将移除这个窗口的读数，其他窗口不变。继续吗？'))return;
        updates[hours]=null;
        delete draft[hours];
        hours='';
        showSample();
      };
    }
    function updateTime(){
      if(!hours)return;
      const start=Date.parse(f('at').value+'+08:00');
      const end=start+Number(hours)*3600000;
      const line=sampleFields.querySelector('.readtime');
      const observed=draft[hours]?.observedAt;
      line.textContent=observed?'平台读取于 '+timestamp(observed)+'　·　同一小时内更新原读数':
        Number.isFinite(end)?'观察截至 '+timestamp(beijing(end))+(end>Date.now()?'　尚未到达，请先登记发布':'　同一窗口再次保存将更新原读数'):'请先填写实际发布时间';
    }
    function capture(){
      if(!hours)return true;
      const sample={};
      for(const el of sampleFields.querySelectorAll('[data-reading]')){
        if(!el.reportValidity())return false;
        if(el.value.trim()!=='')sample[el.dataset.reading]=el.type==='number'?el.valueAsNumber:el.value.trim();
      }
      if(Object.keys(sample).length){
        if(draft[hours]?.observedAt)sample.observedAt=draft[hours].observedAt;
        draft[hours]=sample;
        updates[hours]=sample;
      }else if(draft[hours]){
        alert.textContent='如需清空本窗口，请使用「移除此窗口读数」。';
        return false;
      }
      return true;
    }
    slot.onchange=()=>{
      if(!capture()){slot.value=hours;return;}
      hours=slot.value;showSample();
    };
    f('at').oninput=updateTime;
    f('稿件形式').onchange=()=>{if(capture())showSample();};
    const pull=$('#pull'), matches=$('#matches'), status=form.querySelector('.readbar small');
    function accept(item,observedAt){
      if(!capture())return;
      const id=postRef(w.platform,item.url)?.id;
      if(boundId&&boundId!==id&&Object.keys(draft).length){
        alert.textContent='已有其他作品的读数，请先核对原帖。';return;
      }
      const at=item.at||f('at').value;
      const age=elapsed(at,observedAt);
      if(!Number.isFinite(age)||age<0){
        alert.textContent='没有读到有效的发布时间，请补填时间后再选。';return;
      }
      f('url').value=item.url;
      boundId=id;
      f('at').value=at;
      const fields=Object.keys(item.values);
      if(fields.length){
        hours=String(age);
        draft[hours]=updates[hours]={...draft[hours],...item.values,observedAt};
      }
      matches.replaceChildren();
      showSample();
      status.textContent=(fields.length?'已带入 '+fields.length+' 项读数':'仅带入发布信息')+'，请核对后保存。';
      f('at').max=beijing();
    }
    if(pull)pull.onclick=async()=>{
      if(busy||!capture())return;
      const url=f('url').value.trim();
      if(w.platform==='X'&&!postRef('X',url)){
        alert.textContent='请先粘贴 X 帖子的完整链接';f('url').focus();return;
      }
      busy=true;alert.textContent='';matches.replaceChildren();
      const controls=[...form.elements];
      controls.forEach(el=>el.disabled=true);
      status.textContent='正在通过 Ego Lite 读取…';
      try{
        const {items,matched,observedAt}=await platformAction({key:w.key,action:'read',url});
        if(matched&&items[0].at){accept(items[0],observedAt);return;}
        status.textContent='请选择与本稿对应的作品，确认后再保存。';
        for(const item of items){
          const b=document.createElement('button');
          b.type='button';
          b.textContent=(item.at?timestamp(item.at):'请补时间')+'　'+item.title+'　·　'+item.url.split('/').at(-1);
          b.onclick=()=>accept(item,observedAt);
          matches.append(b);
        }
      }catch(e){alert.textContent=e.message;status.textContent='可手动填写，原数据保留。';}
      finally{busy=false;controls.forEach(el=>el.disabled=false);}
    };
    async function save(action){
      if(busy)return;
      const input={key:w.key,version:w.post?.version||0,action};
      if(action==='save'){
        if(!capture())return;
        if(boundId&&boundId!==postRef(w.platform,f('url').value.trim())?.id&&Object.values(draft).some(s=>s.observedAt)){
          alert.textContent='链接与采集作品不同，请核对原帖或移除原有平台读数。';return;
        }
        Object.assign(input,{at:f('at').value,url:f('url').value.trim(),format:f('稿件形式').value,
          source:f('稿件分发').value,minutes:f('minutes').value===''?null:f('minutes').valueAsNumber,samples:updates});
      }
      busy=true;alert.textContent='';
      const buttons=[...form.querySelectorAll('button')];
      buttons.forEach(b=>b.disabled=true);
      try{
        await commit(input,post=>{
          if(post.active){
            const previous=filter;
            filter=defaults({...w,post});
            if(hours&&post.samples[hours])filter.hours=Number(hours);
            const s=post.samples[filter.hours];
            if(previous?.platform===w.platform&&score(s,previous.metric)!=null)filter.metric=previous.metric;
            if(s&&score(s,filter.metric)==null)filter.metric=Object.keys(labels).find(k=>score(s,k)!=null)||filter.metric;
            listFilter='';listPlatform='';
          }
          dialog.close();
        });
      }catch(e){alert.textContent=e.message;}
      finally{busy=false;buttons.forEach(b=>b.disabled=false);}
    }
    dialog.oncancel=e=>{if(busy)e.preventDefault();};
    $('#reviewclose').onclick=$('#backreview').onclick=()=>dialog.close();
    if($('#undo'))$('#undo').onclick=()=>{
      if(confirm('撤回本机登记并保留读数，原有排期或旧登记表记录会重新显示。不会更改平台上的内容。'))save('undo');
    };
    form.onsubmit=e=>{e.preventDefault();save('save');};
    showSample();dialog.showModal();dialog.scrollTop=0;
  }
  return {render,edit};
}
