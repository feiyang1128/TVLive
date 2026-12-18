'use strict'
const $=id=>document.getElementById(id)
let data=null,selected=-1,statuses=[],groups=[],timer,expires,epoch=0
function node(tag,text,cls=''){const e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
function toast(text){$('toast').hidden=false;$('toast').textContent=text;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,4200)}
function lock(){
 epoch++;data=null;statuses=[];groups=[];clearTimeout(expires)
 for(const id of ['edit','signin'])$(id).reset()
 for(const id of ['modal','linkBox'])$(id).close()
 for(const id of ['epg','link','query'])$(id).value=''
 $('list').replaceChildren();$('channels').replaceChildren()
 $('admin').hidden=$('account').hidden=true;$('login').hidden=false
}
async function api(path,body){
 const start=epoch
 const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 if(start!==epoch)throw Error('会话已切换')
 const j=await r.json()
 if(!r.ok){if(r.status===401)lock();throw Error(j.error||'请求失败')}
 return j
}
function action(text,fn){const b=node('button',text);b.onclick=async()=>{try{await fn()}catch(e){toast(e.message)}};return b}
function reset(d){
 data=d;statuses=[];groups=[];$('enabled').textContent=d.sources.filter(x=>x.enabled).length+' / '+d.sources.length
 $('count').textContent=$('routes').textContent='—';$('note').textContent='点击「刷新频道」查看当前合并结果。'
 $('epg').value=d.epg;$('channels').replaceChildren()
 $('copy').disabled=!d.token||!d.sources.some(x=>x.enabled);$('revoke').disabled=!d.token;$('rotate').textContent=d.token?'更换链接':'启用订阅'
 list()
}
function list(){
 const box=$('list');box.replaceChildren()
 if(!data.sources.length)box.append(node('div','还没有来源。添加第一份 HTTPS 直播列表。','empty'))
 data.sources.forEach((s,i)=>{
 const r=node('div','','row item'),info=node('div','','info'),stat=statuses.find(x=>x.name===s.name)
 info.append(node('strong',s.name),node('span',new URL(s.url).hostname+(s.ua?' · 独立 UA':'')+(s.enabled?'':' · 已停用')))
 if(stat)info.append(node('p',stat.error||stat.count+' 条记录',stat.error?'bad':''))
 const buttons=node('div','','row')
 buttons.append(action('编辑',()=>openSource(i)),action(s.enabled?'停用':'启用',()=>save(data.sources.map((v,n)=>n===i?{...v,enabled:!v.enabled}:v))),action('删除',()=>{if(confirm('删除来源「'+s.name+'」？'))return save(data.sources.filter((_,n)=>n!==i))}))
 r.append(info,buttons);box.append(r)
 })
}
async function save(sources,epg=data.epg){
 if(new Set(sources.map(x=>x.name)).size!==sources.length)throw Error('来源名称重复，请使用不同名称')
 const d=await api('save',{sources,epg,revision:data.revision})
 reset(d);toast('已保存，下次请求订阅时生效')
}
async function load(){
 const d=await api('config')
 $('login').hidden=true;$('admin').hidden=$('account').hidden=false
 reset(d);clearTimeout(expires);expires=setTimeout(lock,3600000)
}
$('signin').onsubmit=async e=>{
 e.preventDefault();$('loginMsg').textContent=''
 try{await api('login',{user:$('user').value,password:$('password').value});$('password').value='';await load()}catch(e){$('loginMsg').textContent=e.message}
}
$('logout').onclick=async()=>{try{await api('logout',{});lock()}catch(e){lock();$('loginMsg').textContent='退出请求未确认，请关闭浏览器或清除此站点 Cookie。'}}
function openSource(i){
 selected=i;$('edit').reset();$('single').hidden=i===-2;$('multi').hidden=i!==-2;$('error').textContent=''
 $('heading').textContent=i===-2?'批量导入':i<0?'添加来源':'编辑来源'
 const s=data.sources[i]
 if(s){$('name').value=s.name;$('address').value=s.url;$('ua').value=s.ua;$('headers').value=JSON.stringify(s.headers,null,2)}
 $('modal').showModal()
}
$('add').onclick=()=>openSource(-1);$('bulk').onclick=()=>openSource(-2)
$('close').onclick=()=>$('modal').close();$('modal').onclose=()=>$('edit').reset()
function source(x){
 const url=String(x.url||'').trim(),name=String(x.name||'').trim()
 if(!name||!/^https:\/\//i.test(url))throw Error('请填写名称和 HTTPS 直播列表直链')
 const headers={...(x.headers||x.header||{})}
 let ua=x.ua||''
 for(const k of Object.keys(headers))if(k.toLowerCase()==='user-agent'){ua=ua||headers[k];delete headers[k]}
 if(x.referer)headers.Referer=x.referer
 if(x.origin)headers.Origin=x.origin
 return {name,url,ua,headers,enabled:x.enabled!==false}
}
$('edit').onsubmit=async e=>{
 e.preventDefault()
 try{
 const all=data.sources.slice()
 if(selected===-2){
 const text=$('lines').value.trim()
 if(!text)throw Error('请先粘贴列表')
 const arr=text.startsWith('{')?JSON.parse(text).lives:text.split(/\r?\n/).filter(s=>s.trim()).map(s=>{const i=s.search(/[,，]/);return {name:i>0?s.slice(0,i):'',url:s.slice(i+1)}})
 if(!Array.isArray(arr)||!arr.length)throw Error('没有找到 lives 数组')
 all.push(...arr.map(source))
 }else{
 const headers=JSON.parse($('headers').value.trim()||'{}')
 if(!headers||typeof headers!=='object'||Array.isArray(headers))throw Error('请求头请填写 JSON 对象')
 all[selected<0?all.length:selected]=source({name:$('name').value,url:$('address').value,ua:$('ua').value.trim(),headers,enabled:all[selected]?.enabled})
 }
 await save(all);$('modal').close()
 }catch(e){$('error').textContent=e instanceof SyntaxError?'JSON 格式错误':e.message}
}
function display(){
 const q=$('query').value.trim().toLowerCase(),box=$('channels');box.replaceChildren()
 for(const g of groups){
 const match=g.channels.filter(c=>(g.name+c.name).toLowerCase().includes(q))
 if(!match.length)continue
 const d=node('details','');d.append(node('summary',g.name+' · '+match.length))
 d.ontoggle=()=>{if(d.open&&d.children.length===1)for(const c of match)d.append(node('div',c.name+'　'+c.count+' 条线路'))}
 d.open=!!q;box.append(d)
 }
}
$('query').oninput=display
$('check').onclick=async()=>{
 const v=data.revision;$('check').disabled=true;$('note').textContent='正在读取启用的列表…'
 try{
 const j=await api('check',{});if(data.revision!==v)return
 groups=j.groups;statuses=j.stats;list();display()
 $('count').textContent=groups.reduce((a,g)=>a+g.channels.length,0);$('routes').textContent=j.total
 $('note').textContent='已读取 '+statuses.filter(s=>!s.error).length+' / '+statuses.length+' 份列表。仅检查列表，不验证播放。'
 }catch(e){toast(e.message);$('note').textContent='刷新失败'}finally{$('check').disabled=false}
}
$('saveEpg').onclick=()=>save(data.sources,$('epg').value.trim()).catch(e=>toast(e.message))
$('format').onchange=()=>{$('how').textContent=({json:'填入 TVBox 配置地址，适用于只看直播的设备。',groups:'填入 TVBox 配置助手的直播源地址。客户端需支持分组 JSON。',m3u:'填入支持 M3U 的播放器，UA 生效情况取决于客户端。',txt:'按 # 分隔线路，不包含 UA 或节目表。'})[$('format').value]}
$('format').onchange()
$('copy').onclick=async()=>{
 const url=location.origin+'/s/'+data.token+'.'+$('format').value
 try{await navigator.clipboard.writeText(url);toast('已复制私人订阅地址')}catch{$('link').value=url;$('linkBox').showModal();$('link').select()}
}
$('dismiss').onclick=()=>$('linkBox').close();$('linkBox').onclose=()=>$('link').value=''
for(const id of ['rotate','revoke'])$(id).onclick=async()=>{
 if(data.token&&!confirm('所有旧格式订阅地址都会立即失效，继续吗？'))return
 try{reset(await api(id,{revision:data.revision}));toast(id==='rotate'?'已生成新链接':'已停用所有订阅')}catch(e){toast(e.message)}
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
if(location.protocol==='file:')$('loginMsg').textContent='请部署到 Workers 后登录。此页面不会在本地文件中保存密码。'
else load().catch(e=>{if(e.message!=='请重新登录')$('loginMsg').textContent=e.message})
