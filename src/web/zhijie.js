// 共用麦田的 esc、logo、api、toast。原稿和附件只在打开时加载。
import {actual,recordButton,reviewPanel} from './zhijie-review-ui.mjs';
import {prepare,supported} from './zhijie-platform-ui.mjs';
(() => {
  const view=$('#surface'), drawer=$('#drawer'), editor=$('#editor'), form=$('#taskform');
  const arrow='<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
  const url=f=>'asset?id='+encodeURIComponent(f.id);
  const fileLink=(f,label)=>f?'<a class="action" target="_blank" rel="noopener noreferrer" href="'+url(f)+'">'+esc(label||f.name)+'</a>':'';
  const platform=p=>'<span class="platform">'+logo(({小红书:'xhs',抖音:'douyin',X:'x'})[p]||'')+esc(p)+'</span>';
  const byId=(list,key)=>list.find(t=>t.key===key);
  const choices=(list,label,format=s=>s)=>'<option value="">'+label+'</option>'+[...new Set(list.filter(Boolean))].map(s=>'<option value="'+esc(s)+'">'+esc(format(s))+'</option>').join('');
  const countIssues=items=>new Set(items.map(t=>t.issue)).size;
  const batchLabel=b=>b.slice(0,10)+' · 第 '+(Number(b.slice(11))||1)+' 批';
  const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
  const lanes=['近期','待决定','暂缓','已完成'];
  let data, lane='近期', tab='today', editing, saving=false, generation=0;
  const review=reviewPanel({view,library:()=>data,platform,commit:saveReview});
  async function saveReview(input,success){
    if(saving)throw Error('正在保存，请稍后重试');
    saving=true;generation++;
    try{
      const r=await fetch('review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
      if(r.status===401)throw Error('请重新打开本机启动入口');
      const result=await r.json();
      if(!r.ok)throw Error(result.error||'记录未保存');
      const w=byId(data.works,input.key);
      w.post=result.post;w.published=!!actual(w);
      if(tab==='calendar'){
        const at=actual(w)?.at||timeOf(w);
        if(at)month=at.slice(0,7);
        queue=w.published?'published':at?'planned':'free';
      }
      success(result.post);
      render();
      toast(result.warning||(result.post.active?'记录已保存':'本机登记已撤回'));
    }finally{saving=false;}
  }
  const filters={topics:{},works:{}};
  const stat=(n,label,id)=>'<a href="#'+id+'"><b>'+n+'</b>'+label+'</a>';
  const intro=(title,sub)=>'<div class="intro"><div><h1>'+esc(title)+'</h1><p>'+esc(sub)+'</p></div><div class="stats">'+
    stat(data.topics.length,'个选题','topics')+stat(countIssues(data.works),'期作品','works')+stat(data.works.length,'篇稿件','works')+'</div></div>';
  const laneOf=t=>t.done?'已完成':t.lane;
  function todoList(){
    const list=data.tasks.filter(t=>laneOf(t)===lane);
    $('#todos').innerHTML='<div class="bar"><div class="flex"><h2>运营待办</h2><span class="dim">'+list.length+' 项</span></div><button id="new" class="primary">＋ 新增待办</button></div>'+
      '<div class="seg">'+lanes.map(l=>'<button data-lane="'+l+'" aria-pressed="'+(l===lane)+'" class="'+(l===lane?'sel':'')+'">'+l+' '+data.tasks.filter(t=>laneOf(t)===l).length+'</button>').join('')+'</div>'+
      (list.map(t=>'<div class="todo" data-id="'+esc(t.id)+'"><input type="checkbox" aria-label="'+esc((t.done?'恢复 ':'完成 ')+t.title)+'" '+(t.done?'checked':'')+'><button class="tdesc plain" data-info><strong>'+esc(t.title)+'</strong>'+(t.note?'<small class="clip">'+esc(t.note)+'</small>':'')+'</button><button class="tiny plain" data-edit>编辑</button></div>').join('')||'<div class="empty">这一栏没有待办</div>');
  }
  function dashboard(){
    const batch=data.batches[0], picks=data.topics.filter(t=>t.batch===batch&&!['太技术','没兴趣'].includes(data.plan.marks[t.key])).sort((a,b)=>(b.score??-1)-(a.score??-1)).slice(0,5);
    const title=new Date().toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'});
    const pending=data.works.filter(w=>!w.published);
    const n=data.works.length-pending.length;
    view.innerHTML=intro('今天的创作',title+'　·　'+(n?'已登记发布 '+n+' 篇':'尚无发布记录'))+nextPlan()+
      '<div class="split"><section id="todos" class="panel"></section><section class="panel"><div class="bar"><h2>推荐选题</h2><a class="link" href="#topics">查看全部</a></div>'+
      (batch?'<p class="dim">'+(batch.slice(0,10)===today()?'今日':'历史')+'批次　'+batchLabel(batch)+'　按编辑分排序</p>':'')+
      (picks.map((t,i)=>i===0?
      '<button class="feature" data-topic="'+esc(t.key)+'"><span class="tagline">'+platform(t.platform)+' · '+esc(t.column)+' · '+(t.score??'—')+' 分</span><b>'+esc(t.title)+'</b><small>'+esc(t.insight)+'</small></button>':
      '<button class="pick plain" data-topic="'+esc(t.key)+'"><span class="number">0'+(i+1)+'</span><span class="subject">'+esc(t.title)+'</span>'+platform(t.platform)+arrow+'</button>').join('')||'<div class="empty">暂无选题，请查看资料目录</div>')+
      '</section></div><div class="bar workshead"><div class="flex"><h2>待审稿件</h2><small>最近一期</small></div><a href="#works" class="link">打开作品库</a></div>'+
      workCards(pending.filter(w=>w.issue===pending[0]?.issue));
    todoList();
  }
  function workCards(list){
    if(!list.length)return '<div class="empty">暂无匹配的稿件</div>';
    return '<div class="worksgrid">'+list.map(w=>{
      const pic=w.attachments.find(f=>/封面|^01\./.test(f.name)&&f.type.startsWith('image/'));
      return '<button class="work" data-work="'+esc(w.key)+'"><div class="bar">'+platform(w.platform)+'<small>'+esc(w.issue)+' 期 · '+(w.published?'已登记发布':timeOf(w)?'拟发 '+displayTime(timeOf(w)):'未排期')+'</small></div><div class="flex">'+
        (pic?'<img class="workpic" loading="lazy" alt="" src="'+url(pic)+'">':'')+
        '<div><strong>'+esc(w.title)+'</strong><span class="twoline">'+esc(w.angle)+'</span></div></div><div class="bar dim">'+
        (w.attachments.length?w.attachments.length+' 份附件':'正文')+arrow+'</div></button>';
    }).join('')+'</div>';
  }
  function library(){
    const topic=tab==='topics', list=data[tab], state=filters[tab];
    view.innerHTML=intro(topic?'选题库':'作品库',topic?'按批次保留原始编号。编辑分用于选题比较。':'每期按平台区分版本，分镜、字幕和配图随稿查看。')+
      '<section class="panel"><div class="filters"><input type="search" aria-label="搜索" placeholder="'+(topic?'搜索标题、主题、切入点…':'搜索期号、标题、标签…')+'">'+
      '<select aria-label="平台">'+choices(list.map(t=>t.platform),'全部平台')+'</select><select aria-label="范围">'+choices(topic?data.batches:list.map(w=>w.issue),'全部'+(topic?'批次':'期号'),topic?batchLabel:undefined)+
      '</select>'+(topic?'<select aria-label="栏目">'+choices(list.map(t=>t.column),'全部栏目')+'</select><select aria-label="选题标记">'+choices([...marks,'已关联','未标记'],'全部标记')+'</select>':'')+'<button id="reset">清空筛选</button></div><div class="bar"><span class="dim" id="total"></span></div><div id="results"></div></section>';
    const fields=[...view.querySelectorAll('input,select')];
    function update(){
      const [q,plat,range,col,mark]=fields.map(f=>f.value.trim());
      state.values=fields.map(f=>f.value);
      const hits=list.filter(t=>(!plat||t.platform===plat)&&(!range||(topic?t.batch:t.issue)===range)&&(!col||t.column===col)&&
        (!mark||(mark==='已关联'?issuesOf(t.key).length:mark==='未标记'?!data.plan.marks[t.key]:data.plan.marks[t.key]===mark))&&
        [t.title,t.key,t.theme,t.column,t.topic,t.tags,t.insight,t.angle,t.stage,t.platform].join(' ').toLowerCase().includes(q.toLowerCase()));
      $('#total').textContent='显示 '+hits.length+' / '+list.length;
      $('#results').innerHTML=topic?(hits.map(topicRow).join('')||'<div class="empty">没有匹配选题，试试清空筛选。</div>'):
        [...new Set(hits.map(w=>w.issue))].map(issue=>{
          const group=hits.filter(w=>w.issue===issue);
          const count=topicsOf(issue).length;
          return '<div class="workshead bar"><h3>第 '+esc(issue)+' 期　'+esc(group[0].topic)+'</h3>'+
            planButton(issue,count?'已关联 '+count+' 题 · 排期':'关联与排期')+'</div>'+workCards(group);
        }).join('')||'<div class="empty">没有匹配的稿件</div>';
    }
    fields.forEach((el,i)=>{el.value=state.values?.[i]||'';el.oninput=update});
    $('#reset').onclick=()=>{fields.forEach(el=>el.value='');update()};update();
  }
  const planning=$('#planning'), planform=$('#planform');
  const marks=['想讲','备用','太技术','没兴趣'];
  function topicRow(t){
    const mark=data.plan.marks[t.key], linked=issuesOf(t.key);
    const meta=[batchLabel(t.batch)+'　#'+t.no,t.column,t.stage,t.minutes?t.minutes+' 分钟':'',linked.length?'已关联 '+linked.join('、')+' 期':''];
    return '<div class="topicline"><button class="topicrow plain" data-topic="'+esc(t.key)+'">'+platform(t.platform)+
      '<span class="subject">'+esc(t.title)+'<small class="clip">'+esc(meta.filter(Boolean).join(' · '))+'</small></span><span class="score">'+(t.score??'—')+'</span></button>'+
      '<div class="rowactions"><button class="'+(mark?'marked':'')+'" aria-pressed="'+!!mark+'" data-mark="'+esc(t.key)+'" data-choice="'+esc(mark||'想讲')+'">'+esc(mark||'想讲')+'</button>'+
      '<button data-connect="'+esc(t.key)+'">'+(linked.length?'再关联':'关联作品')+'</button></div></div>';
  }
  const issues=()=>[...new Set(data.works.map(w=>w.issue))];
  const topicsOf=issue=>data.plan.links[issue]||[];
  const issuesOf=key=>Object.keys(data.plan.links).filter(i=>topicsOf(i).includes(key));
  const timeOf=w=>w.published?'':data.plan.times[w.key]||'';
  const displayTime=at=>(at.startsWith(today().slice(0,4))?at.slice(5):at).replace('T',' ');
  const scheduled=()=>data.works.filter(timeOf).sort((a,b)=>timeOf(a).localeCompare(timeOf(b)));
  const issueName=i=>data.works.find(w=>w.issue===i)?.topic||'';
  const planButton=(issue,label,work='')=>'<button type="button" class="planbtn" data-plan="'+esc(issue)+'" data-focus="'+esc(work)+'">'+esc(label)+'</button>';
  function topicTools(t){
    const current=data.plan.marks[t.key];
    return '<div class="tools"><div class="seg">'+marks.map(m=>'<button data-mark="'+esc(t.key)+'" data-choice="'+m+'" aria-pressed="'+(m===current)+'" class="'+(m===current?'sel':'')+'">'+m+'</button>').join('')+
      '</div><div class="buttons"><button class="primary" data-connect="'+esc(t.key)+'">关联作品</button></div>'+
      issuesOf(t.key).map(i=>{
        const group=data.works.filter(w=>w.issue===i);
        return '<div class="buttons linkedgroup">'+planButton(i,'第 '+i+' 期 · '+(group.length?'查看排期':'待重连'))+
          group.map(w=>'<button title="'+esc(w.title)+'" data-work="'+esc(w.key)+'">'+platform(w.platform)+' 原稿</button>').join('')+'</div>';
      }).join('')+'</div>';
  }
  function workTools(w){
    const post=actual(w);
    const status=post?'<div class="actualpost">已发布　'+esc(post.at.replace('T',' '))+'　<a target="_blank" rel="noopener noreferrer" href="'+esc(post.url)+'">查看原帖 ↗</a></div>':'';
    const draft=!post&&supported(w)?'<button id="prepare" class="primary" disabled>准备发布</button>':'';
    return '<div class="tools">'+status+'<div class="buttons">'+draft+recordButton(w)+planButton(w.issue,w.published?'关联选题':timeOf(w)?'修改排期 · '+displayTime(timeOf(w)):'关联选题与排期',w.key)+
      '</div>'+topicsOf(w.issue).map(key=>{
        const t=byId(data.topics,key);
        return t?'<button class="linked" data-topic="'+esc(key)+'">关联选题　'+esc(t.title)+'</button>':'<small>待重连　'+esc(key)+'</small>';
      }).join('')+'</div>';
  }
  async function writePlan(change,onSuccess){
    if(saving)return;
    const active=document.querySelector('dialog[open]');
    const alert=planning.open?planform.querySelector('[role=alert]'):null;
    if(alert)alert.textContent='';
    saving=true;generation++;$('#apply').disabled=true;
    try{
      const res=await fetch('plan',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...change,version:data.plan.version})});
      if(res.status===401)throw Error('请重新打开本机启动入口');
      const result=await res.json();
      if(!res.ok)throw Error(result.error||'保存失败');
      data.plan=result.plan;
      onSuccess();
      render();
      if(result.warning)toast(result.warning);
    }catch(e){
      if(alert)alert.textContent=e.message;
      else if(active?.open){
        let error=active.querySelector('.planerror');
        if(!error){error=document.createElement('p');error.className='planerror';active.querySelector('.tools').append(error);}
        error.textContent=e.message;
      }else toast(e.message);
    }finally{saving=false;$('#apply').disabled=false;}
  }
  function markTopic(key,value){
    const mark=data.plan.marks[key]===value?'':value;
    return writePlan({action:'mark',topic:key,mark},()=>{
      if(drawer.open)topicDetail(key);
      else toast(mark?'已标记为「'+mark+'」':'已撤回标记');
    });
  }
  function editPlan({issue,topic,work,day}){
    if(saving)return;
    drawer.close();
    const options=issues();
    if(!options.length&&!issue)return toast('作品库暂无稿件，可以先标记想讲');
    const target=byId(data.topics,topic);
    const fields=$('#planfields');
    planform.querySelector('[role=alert]').textContent='';
    fields.innerHTML=(target?'<div class="fromtopic"><small>选题</small><strong>'+esc(target.title)+'</strong></div>':'')+
      (issue?'<h3>第 '+esc(issue)+' 期　'+esc(issueName(issue)||'作品待重连')+'</h3>':
      '<label>关联到哪期作品<select id="chooseissue" required>'+choices(options,'选择已有作品',i=>'第 '+i+' 期　'+issueName(i))+'</select></label>')+
      '<div id="issuebody"></div>';
    function showIssue(id){
      const group=data.works.filter(w=>w.issue===id);
      const selected=new Set(topicsOf(id));
      if(topic)selected.add(topic);
      const missing=[...selected].filter(k=>!byId(data.topics,k));
      const ordered=[...data.topics].sort((a,b)=>Number(selected.has(b.key))-Number(selected.has(a.key))||
        Number(data.plan.marks[b.key]==='想讲')-Number(data.plan.marks[a.key]==='想讲'));
      const row=(k,title,sub)=>'<label class="topiccheck"><input type="checkbox" value="'+esc(k)+'" '+(selected.has(k)?'checked':'')+'><span>'+esc(title)+'<small>'+esc(sub)+'</small></span></label>';
      const times=group.map(w=>{
        const at=timeOf(w);
        const val=at||((day&&work===w.key)?day+'T18:00':'');
        return '<div class="timerow'+(w.key===work?' focusrow':'')+'"><div>'+platform(w.platform)+'<small class="clip">'+esc(w.title)+'</small></div>'+
          (w.published?'<small>已登记发布</small>':'<input aria-label="'+esc(w.platform)+' 拟发时间" type="datetime-local" min="1000-01-01T00:00" max="9999-12-31T23:59" data-time="'+esc(w.key)+'" value="'+esc(val)+'"><button type="button" data-clear '+(val?'':'disabled')+'>清除</button>')+'</div>';
      }).join('');
      const lost=Object.keys(data.plan.times).filter(k=>k.startsWith(id+'/')&&!byId(data.works,k));
      $('#issuebody').innerHTML='<details id="relations" '+(!topic&&!work&&!selected.size?'open':'')+'><summary></summary>'+
        '<input type="search" id="findtopic" aria-label="搜索关联选题" placeholder="搜索标题、批次或编号"><div class="topicchecks">'+
        missing.map(k=>row(k,'待重连',k)).join('')+ordered.map(t=>row(t.key,t.title,[batchLabel(t.batch),'#'+t.no,data.plan.marks[t.key]].filter(Boolean).join(' · '))).join('')+
        '<small id="nonefound" hidden>没有匹配选题</small></div></details>'+
        '<div id="chosen"></div><h3>平台排期</h3><small>北京时间 · 仅保存本机计划，不会自动发布</small>'+
        times+lost.map(k=>'<label class="topiccheck"><input type="checkbox" data-lost="'+esc(k)+'">移除待重连排期　'+esc(k+' '+data.plan.times[k].replace('T',' '))+'</label>').join('')+
        '<small class="hint">清除时间后保存，即可取消该平台排期。解除选题关联会保留已有排期。</small>';
      const checks=[...fields.querySelectorAll('.topicchecks input')];
      function chosen(){
        const items=checks.filter(c=>c.checked);
        $('#relations summary').textContent='关联选题（'+items.length+'）';
        $('#chosen').innerHTML=items.map(c=>'<button type="button" class="removechip" data-unlink="'+esc(c.value)+'">'+esc(byId(data.topics,c.value)?.title||c.value)+'　×</button>').join('');
      }
      chosen();
      $('#relations').onchange=chosen;
      $('#findtopic').oninput=e=>{
        let found=0;
        const q=e.target.value.toLowerCase().trim();
        for(const c of checks){
          const show=(c.value+' '+c.parentNode.textContent).toLowerCase().includes(q);
          c.parentNode.hidden=!show;
          if(show)found++;
        }
        $('#nonefound').hidden=!!found;
      };
      $('#chosen').onclick=e=>{
        const c=checks.find(c=>c.value===e.target.dataset.unlink);
        if(c){c.checked=false;chosen();}
      };
      for(const field of fields.querySelectorAll('[data-time]')){
        const clear=field.nextElementSibling;
        clear.onclick=()=>{field.value='';clear.disabled=true;field.focus();};
        field.oninput=()=>{clear.disabled=!field.value&&!field.validity.badInput;};
      }
      planform.onsubmit=e=>{
        e.preventDefault();
        const topics=checks.filter(c=>c.checked).map(c=>c.value);
        const changes={};
        for(const field of fields.querySelectorAll('[data-time]')){
          if(field.value!==(data.plan.times[field.dataset.time]||''))changes[field.dataset.time]=field.value;
        }
        for(const c of fields.querySelectorAll('[data-lost]:checked'))changes[c.dataset.lost]='';
        const at=Object.values(changes).filter(Boolean).sort()[0];
        writePlan({action:'issue',issue:id,topics,times:changes},()=>{
          planning.close();
          if(at){
            month=at.slice(0,7);calFilter='';queue='planned';
            location.hash='calendar';
          }else if(tab==='calendar'&&Object.keys(changes).length)queue='free';
          toast(at?'已保存平台排期':'创作计划已保存');
        });
      };
    }
    if(issue)showIssue(issue);
    else {
      planform.onsubmit=e=>e.preventDefault();
      $('#chooseissue').onchange=e=>{
        if(e.target.value)showIssue(e.target.value);
        else $('#issuebody').innerHTML='';
      };
    }
    planning.showModal();
    planning.scrollTop=0;
    if(!issue)$('#chooseissue').focus();
  }
  planning.oncancel=e=>{if(saving)e.preventDefault();};
  $('#dismiss').onclick=$('#discard').onclick=()=>{if(!saving)planning.close();};
  planform.onkeydown=e=>{if(e.key==='Enter'&&e.target.type==='search')e.preventDefault();};
  let month=today().slice(0,7),calFilter='',queue='free';
  const dayKey=d=>d.toISOString().slice(0,10);
  function shiftMonth(step){
    const d=new Date(month+'-01T00:00Z');
    d.setUTCMonth(d.getUTCMonth()+step);
    const next=dayKey(d).slice(0,7);
    if(/^[1-9]\d{3}-\d{2}$/.test(next))month=next;
    calendar();
  }
  const calendarTime=w=>actual(w)?.at||timeOf(w);
  function queueItem(w,day=''){
    const at=calendarTime(w);
    return '<div class="queueitem"><button class="plain" data-work="'+esc(w.key)+'"><span>'+platform(w.platform)+'<small>'+esc(w.issue)+' 期'+(at?' · '+esc(at.replace('T',' ')):'')+'</small></span><strong>'+esc(w.title)+'</strong></button>'+
      (w.published?recordButton(w):'<button data-plan="'+esc(w.issue)+'" data-focus="'+esc(w.key)+'" data-day="'+day+'">'+(at?'改期':'排期')+'</button>')+'</div>';
  }
  function dayView(day){
    const visible=w=>!w.published&&(!calFilter||w.platform===calFilter);
    const plans=scheduled().filter(w=>visible(w)&&timeOf(w).startsWith(day));
    const free=data.works.filter(w=>visible(w)&&!timeOf(w));
    const posted=data.works.filter(w=>w.published&&(!calFilter||w.platform===calFilter)&&calendarTime(w).startsWith(day));
    open(day.replaceAll('-',' / ')+'　·　北京时间',(posted.length?'<h2>实际发布</h2>'+posted.map(w=>queueItem(w)).join(''):'')+'<h2>当日计划</h2>'+
      (plans.map(w=>queueItem(w)).join('')||'<p>这天暂无排期</p>')+
      '<h3>可以安排的稿件</h3>'+(free.map(w=>queueItem(w,day)).join('')||'<small>没有未排期稿件</small>'));
  }
  function calendar(){
    const now=today();
    const start=new Date(month+'-01T00:00Z');
    const offset=(start.getUTCDay()+6)%7;
    const last=new Date(start);last.setUTCMonth(last.getUTCMonth()+1,0);
    const days=Math.ceil((offset+last.getUTCDate())/7)*7;
    const visible=w=>!calFilter||w.platform===calFilter;
    const planned=scheduled().filter(visible);
    const posted=data.works.filter(w=>visible(w)&&w.published).sort((a,b)=>calendarTime(b).localeCompare(calendarTime(a)));
    const free=data.works.filter(w=>visible(w)&&!w.published&&!timeOf(w));
    const byDay=new Map();
    for(const w of [...planned,...posted]){
      const key=calendarTime(w).slice(0,10);
      if(!byDay.has(key))byDay.set(key,[]);
      byDay.get(key).push(w);
    }
    const grid=Array.from({length:days},(_,i)=>{
      const d=new Date(+start+(i-offset)*86400000),key=dayKey(d),items=byDay.get(key)||[];
      return '<div class="cal-d'+(key===now?' today':'')+(key.startsWith(month)?'':' outside')+'">'+
        '<button class="plain cal-n" data-date="'+key+'" aria-label="'+key+' 的计划">'+d.getUTCDate()+(key===now?'<span>今天</span>':'')+'</button>'+
        items.map(w=>'<button '+(w.published?'class="event posted" data-review="'+esc(w.key)+'"':'class="event" data-plan="'+esc(w.issue)+'" data-focus="'+esc(w.key)+'"')+' title="'+esc(w.title)+'" aria-label="'+esc((w.published?'已发布 ':'')+w.platform+' '+calendarTime(w)+' '+w.title)+'">'+
          '<span>'+logo(({小红书:'xhs',抖音:'douyin',X:'x'})[w.platform]||'')+(w.published?'已发 ':'')+esc(calendarTime(w).slice(11))+'</span><b>'+esc(w.title)+'</b></button>').join('')+
        (items.length?'<button class="daycount" data-date="'+key+'">'+items.length+' 篇</button>':'')+'</div>';
    }).join('');
    const list=queue==='free'?free:queue==='planned'?planned:posted;
    const lost=new Set(Object.keys(data.plan.links).filter(i=>!issues().includes(i)||topicsOf(i).some(k=>!byId(data.topics,k))));
    for(const key of Object.keys(data.plan.times))if(!byId(data.works,key))lost.add(key.split('/')[0]);
    const orphanMarks=Object.keys(data.plan.marks).filter(k=>!byId(data.topics,k));
    view.innerHTML='<div class="intro"><div><h1>发布日历</h1><p>北京时间　·　蓝色为计划，绿色为实际发布。排期不会自动发稿。</p></div>'+
      '<select id="calplatform" aria-label="日历平台">'+choices(data.works.map(w=>w.platform),'全部平台')+'</select></div>'+
      ((lost.size||orphanMarks.length)?'<div class="buttons missing">资料待重连　'+[...lost].map(i=>planButton(i,'第 '+i+' 期')).join('')+
        orphanMarks.map(k=>'<button data-mark="'+esc(k)+'" data-choice="">移除标记 '+esc(k)+'</button>').join('')+'</div>':'')+
      '<div class="calendarbody"><section class="panel cal"><div class="calbar"><div><h2>'+month.slice(0,4)+' 年 '+Number(month.slice(5))+' 月</h2><small>计划 '+planned.filter(w=>timeOf(w).startsWith(month)).length+' · 已发 '+posted.filter(w=>calendarTime(w).startsWith(month)).length+'</small></div>'+
      '<div><button aria-label="上个月" data-step="-1">‹</button><button data-now>今天</button><button aria-label="下个月" data-step="1">›</button></div></div>'+
      '<div class="cal-h">'+[...'一二三四五六日'].map(day=>'<div>周'+day+'</div>').join('')+'</div><div class="cal-g">'+grid+'</div>'+
      '<small class="hint">点日期安排稿件，点计划可改期或取消。</small></section>'+
      '<section class="panel queue"><h2>平台稿件</h2><div class="seg"><button data-queue="free" class="'+(queue==='free'?'sel':'')+'">未排期 '+free.length+'</button>'+
      '<button data-queue="planned" class="'+(queue==='planned'?'sel':'')+'">已排期 '+planned.length+'</button>'+
      '<button data-queue="published" class="'+(queue==='published'?'sel':'')+'">已发布 '+posted.length+'</button></div>'+
      '<div class="queuelist">'+(list.map(w=>queueItem(w)).join('')||'<div class="empty">'+(queue==='free'?'没有待安排的稿件':queue==='planned'?'还没有平台排期':'尚无发布记录')+'</div>')+'</div></section></div>';
    $('#calplatform').value=calFilter;
    $('#calplatform').onchange=e=>{calFilter=e.target.value;calendar();};
  }
  function nextPlan(){
    const list=scheduled();
    if(!list.length)return '';
    const w=list.find(w=>timeOf(w).slice(0,10)>=today())||list[0];
    return '<a class="nextplan" href="#calendar" data-month="'+timeOf(w).slice(0,7)+'"><strong>发布计划</strong>'+platform(w.platform)+'<span>'+esc(timeOf(w).replace('T',' ')+'　'+w.title)+'</span>'+arrow+'</a>';
  }
  function open(context,content){
    $('#context').textContent=context;$('#detail').innerHTML=content;
    if(!drawer.open)drawer.showModal();
    drawer.scrollTop=0;
  }
  const section=(label,value)=>value?'<h3>'+label+'</h3><p>'+esc(value)+'</p>':'';
  function topicDetail(key){
    const t=byId(data.topics,key);
    if(!t)return toast('找不到原选题，请刷新');
    const labels=['人群','个人角度','证据','传播','共鸣','品牌','商业'];
    open(batchLabel(t.batch)+'　#'+t.no,'<h2>'+esc(t.title)+'</h2><div class="tagline">'+platform(t.platform)+esc([t.column,t.theme,t.stage,t.window,t.minutes?t.minutes+' 分钟':''].filter(Boolean).join(' · '))+'</div>'+
      topicTools(t)+section('切入点',t.insight)+section('怎么讲',t.plan)+section('提问',t.question)+section('证据',t.evidence)+section('需核实',t.caveat)+
      '<h3>原始来源</h3>'+ (t.sources.map(s=>{const label=esc(s.title)+'<small>'+esc([s.date,s.metric,s.seen&&'查阅于 '+s.seen].filter(Boolean).join(' · '))+'</small>';return s.url?'<a class="ref" rel="noopener noreferrer" target="_blank" href="'+esc(s.url)+'">'+label+'</a>':'<span class="ref">'+label+'</span>'}).join('')||'<small>来源待补</small>')+
      section('旧稿对照',[t.relation,...t.history.map(v=>v.join('　'))].filter(Boolean).join('\n'))+
      section('编辑分　'+(t.score??'—'),t.scores.map((v,i)=>labels[i]+' '+v).join('　'))+
      '<div class="buttons">'+fileLink(t.card,'查看原卡')+'<button class="primary" id="copy">复制创作提纲</button></div>');
    $('#copy').onclick=()=>copy([t.title,t.insight,t.plan,t.question,t.caveat,...t.sources.map(s=>s.url)].filter(Boolean).join('\n\n'));
  }
  async function copy(text){
    const button=$('#copy')||$('#copydraft');
    try{await navigator.clipboard.writeText(text);button.textContent='已复制'}catch{button.textContent='请手动选择文字复制'}
  }
  async function workDetail(key) {
    const w=byId(data.works,key);
    if(!w)return toast('找不到稿件，请刷新');
    open('第 '+w.issue+' 期　·　'+w.platform,'<h2>'+esc(w.title)+'</h2><small>'+esc(w.file)+'</small>'+workTools(w)+'<p id="body" class="bodytext">正在读取原稿…</p><div class="buttons">'+fileLink(w.manuscript,'打开原稿')+'<button class="primary" id="copy" disabled>复制正文</button></div>'+
      section('创作角度',w.angle)+section('本期说明',w.brief)+
      (w.attachments.length?'<h3>附件</h3><div class="buttons">'+w.attachments.map(f=>fileLink(f)).join('')+'</div>':'')+
      w.attachments.filter(f=>f.type.startsWith('image/')).map(f=>'<a class="preview" target="_blank" rel="noopener" href="'+url(f)+'"><img loading="lazy" alt="'+esc(f.name)+'" src="'+url(f)+'"></a>').join(''));
    const body=$('#body'),button=$('#copy'),publish=$('#prepare');
    try{
      const r=await fetch(url(w.manuscript));
      if(!r.ok)throw Error();
      body.textContent=await r.text();button.disabled=false;button.onclick=()=>copy(body.textContent);
      if(publish){
        publish.disabled=false;
        publish.onclick=()=>prepare(w,body.textContent,{open,url,copy,platform,time:timeOf(w)});
      }
    }catch{body.textContent='原稿不可读，请关闭后刷新。'}
  }
  function info(t){
    const links=t.links.map(([title,type,key])=>{
      if(type==='guide')return fileLink(data.guides.find(g=>g.name===key),title);
      if(type==='work'||type==='topic')return '<button data-'+type+'="'+esc(key)+'">'+esc(title)+'</button>';
      return '';
    }).join('');
    open('运营待办　·　'+laneOf(t),'<h2>'+esc(t.title)+'</h2><p>'+esc(t.note)+'</p><div class="buttons">'+links+'<button data-id="'+esc(t.id)+'" data-edit>编辑事项</button></div>');
  }
  function edit(t){
    drawer.close();editing=t;
    form.querySelector('h2').textContent=t?'编辑待办':'新增待办';
    form.elements.title.value=t?.title||'';form.elements.note.value=t?.note||'';
    form.elements.lane.value=t?.lane||(lane==='已完成'?'近期':lane);
    form.querySelector('p').textContent='';
    editor.showModal();form.elements.title.focus();
  }
  async function save(task){
    if(saving)return;
    saving=true;generation++;
    try{
      const r=await fetch('todo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(task)});
      if(r.status===401)throw Error('请重新打开本机启动入口');
      const result=await r.json();
      if(!r.ok)throw Error(result.error||'暂时无法保存');
      data.tasks=result.tasks;
      if(editor.open){editor.close();lane=laneOf(task);}
      toast(result.warning||'待办已保存');
    }catch(e){
      if(editor.open)form.querySelector('p').textContent=e.message;
      else toast(e.message);
    }finally{saving=false;if(tab==='today')todoList()}
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(!form.elements.title.value.trim()){form.querySelector('p').textContent='请填写事项';return;}
    save({done:false,...editing,...Object.fromEntries(new FormData(form))});
  };
  $('#cancel').onclick=()=>editor.close();
  $('#close').onclick=()=>drawer.close();
  document.addEventListener('click',e=>{
    const next=e.target.closest('.nextplan');
    if(next){month=next.dataset.month;calFilter='';queue='planned';}
    const b=e.target.closest('button');if(!b||!data)return;
    const t=data.tasks.find(x=>x.id===b.closest('[data-id]')?.dataset.id);
    if(b.dataset.lane){lane=b.dataset.lane;todoList()}
    if(b.id==='new')edit(null);
    if(t&&b.hasAttribute('data-edit'))edit(t);
    if(t&&b.hasAttribute('data-info'))info(t);
    if(b.dataset.topic)topicDetail(b.dataset.topic);
    if(b.dataset.work)workDetail(b.dataset.work);
    if(b.dataset.review&&!saving){
      drawer.close();review.edit(byId(data.works,b.dataset.review),b.dataset.hours);
    }
    if(b.hasAttribute('data-mark'))markTopic(b.dataset.mark,b.dataset.choice);
    if(b.dataset.connect)editPlan({topic:b.dataset.connect});
    if(b.dataset.plan)editPlan({issue:b.dataset.plan,work:b.dataset.focus,day:b.dataset.day});
    if(b.dataset.date)dayView(b.dataset.date);
    if(b.dataset.step)shiftMonth(Number(b.dataset.step));
    if(b.hasAttribute('data-now')){month=today().slice(0,7);calendar();}
    if(b.dataset.queue){queue=b.dataset.queue;calendar();}
  });
  view.onchange=e=>{
    if(e.target.type!=='checkbox')return;
    const t=data.tasks.find(t=>t.id===e.target.closest('[data-id]').dataset.id);
    if(saving){e.target.checked=t.done;return;}
    save({...t,done:e.target.checked});
  };
  function render(){
    if(!data)return;
    const key=location.hash.slice(1);tab=['topics','works','calendar','review'].includes(key)?key:'today';
    document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash==='#'+tab));
    if(tab==='today')dashboard();else if(tab==='calendar')calendar();else if(tab==='review')review.render();else library();
  }
  async function refresh(){
    if(saving)return;
    const id=++generation;$('#refresh').disabled=true;
    try{
      const current=await api('library');
      if(id!==generation)return;
      data=current;
      if(data.avatar){$('.avatar').src=url(data.avatar);$('.avatar').hidden=false;}
      else $('.avatar').hidden=true;
      $('#readtime').textContent=new Date().toLocaleTimeString('zh-CN',{hour12:false})+' 已读取';
      $('#problem').innerHTML=data.issues.length?'<details><summary>'+data.issues.length+' 项资料待检查</summary>'+data.issues.map(esc).join('<br>')+'</details>':'';
      render();
    }catch(e){
      $('#problem').textContent='刷新失败，请重新打开本机启动入口。'+(data?' 当前保留上次结果。':'');
      if(!data)view.textContent='';
      console.error(e);
    }finally{$('#refresh').disabled=false}
  }
  $('#refresh').onclick=refresh;
  window.addEventListener('hashchange',()=>{drawer.close();editor.close();planning.close();$('#reviewer').close();window.scrollTo(0,0);render()});
  refresh();
})();
