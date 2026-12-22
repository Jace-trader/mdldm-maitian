import {clean,splitTopics} from './maitian-copy.mjs';

export const supported=w=>['X','小红书','抖音'].includes(w.platform);

export async function platformAction(input){
  const res=await fetch('platform',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  if(res.status===401)throw Error('请从本机启动入口重新打开');
  const result=await res.json();
  if(!res.ok)throw Error(result.error||'请检查 Ego Lite');
  return result;
}

export function prepare(w,raw,{open,url,copy,platform,time}){
  const x=w.platform==='X',video=w.platform==='抖音';
  const media=w.attachments.filter(a=>a.publishable);
  const {body,topics}=splitTopics(clean(raw));
  const content=x?clean(raw):video?'':body+(topics.length?'\n\n'+topics.map(t=>'#'+t).join(' '):'');
  const hint=video?'口播稿仅供录制，请另填视频简介。':x?'将填写到新帖编辑框。':'图片按文件编号排列，取消勾选可跳过。';
  const missing=video?'在本期目录放入「成片.mp4」后刷新。':'在本期「图文」目录放入编号图片后刷新。';
  const images=media.map((a,i)=>'<label><img src="'+url(a)+'" alt="'+esc(a.name)+'"><span><input type="checkbox" checked value="'+esc(a.id)+'"> 第 '+(i+1)+' 页</span></label>').join('');
  open('第 '+esc(w.issue)+' 期　·　准备发布',
    '<section id="handoff"><div class="bar"><h2>'+platform(w.platform)+' 草稿</h2><small>'+
      (time?'拟发 '+esc(time.replace('T',' ')):'未排期')+'</small></div>'+
    (x?'':'<label class="draftfield">标题<input id="drafttitle" value="'+esc(w.title)+'"></label>')+
    '<label class="draftfield">'+(video?'视频简介':'正文')+'<textarea id="draftbody" rows="'+(video?4:8)+'" placeholder="'+(video?'填写发布页显示的简介':'填写正文')+'">'+esc(content)+'</textarea></label>'+
    '<small>'+hint+'</small>'+
    (x?'':!media.length?'<div class="missing">'+missing+' 演示和预览素材已排除。</div>':
      video?'<video controls preload="metadata" src="'+url(media[0])+'"></video><small>成片.mp4</small>':'<div class="sheets">'+images+'</div>')+
    '<div class="egohelp">使用 Ego Lite 当前登录的账号，填写后请在平台核对并手动发布。此处修改只用于本次填写。</div>'+
    '<div class="buttons"><button data-work="'+esc(w.key)+'">返回原稿</button><button id="copydraft">复制'+(video?'简介':'正文')+'</button>'+
    (x||media.length?'<button id="senddraft" class="primary"></button>':'')+'</div>'+
    '<div role="status"></div><div class="buttons" id="afterfill" hidden></div></section>');
  const panel=$('#handoff'),title=$('#drafttitle'),text=$('#draftbody'),send=$('#senddraft');
  const chosen=()=>video?media.map(m=>m.id):[...panel.querySelectorAll('input:checked')].map(el=>el.value);
  const status=panel.querySelector('[role=status]');
  $('#copydraft').onclick=()=>copy(text.value);
  if(!send)return;
  function update(){
    const n=chosen().length;
    send.textContent=x?'在 X 填写草稿':video?'上传成片并填写草稿':'上传 '+n+' 张图并填写草稿';
    send.disabled=!text.value.trim()||(!x&&(!n||!title.value.trim()));
  }
  panel.oninput=update;
  update();
  send.onclick=async()=>{
    const ids=chosen();
    const input={action:'fill',key:w.key,title:title?.value||'',text:text.value,ids};
    const controls=panel.querySelectorAll('button,input,textarea');
    controls.forEach(el=>el.disabled=true);
    status.textContent='正在打开 Ego Lite，请稍候…';
    try{
      await platformAction(input);
      status.textContent='草稿文字已回读核对。请在平台检查账号、排版和附件，发布后回来登记。';
      send.remove();
      const next=panel.querySelector('#afterfill');
      next.hidden=false;
      next.innerHTML='<button class="primary" data-review="'+esc(w.key)+'">已发布，去登记</button>';
    }catch(e){status.textContent=e.message;}
    finally{controls.forEach(el=>el.disabled=false);update();}
  };
}
