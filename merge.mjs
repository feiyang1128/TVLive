function normal(s){
 const v=s.normalize('NFKC').trim().replace(/(?:[ _-]*(?:高清|超清|标清|HD|FHD))+$/i,'').trim()||s.trim()
 const m=v.match(/^(?:CCTV|央视)[\s_-]*0?(\d{1,2})(\+|PLUS)?(?:[\s_-]*[\u4e00-\u9fa5]+)?$/i)
 return m?'CCTV-'+m[1]+(m[2]?'+':''):v
}
const chanKey=s=>normal(s).replace(/\s/g,'').toUpperCase()
function parseList(text,base='',defaultUA=''){
 let group='',meta=null,ua=defaultUA,rows=[]
 const attr=(s,k)=>s.match(new RegExp('(?:^|\\s)'+k+'="([^"]*)"','i'))?.[1]||''
 function add(name,url,props){
 url=url.trim().replace(/\$[^/?&]*$/,'')
 if(!/^[a-z][\w+.-]*:\/\//i.test(url)){if(!base||!url)return;try{url=new URL(url,base).href}catch{return}}
 if(!/^(https?|rtmps?|rtsp|udp|rtp):\/\//i.test(url)||!name.trim())return
 rows.push({...props,name:normal(name),group:props.group||group,ua,url})}
 for(let line of text.split(/\r?\n/)){
 line=line.trim();if(!line)continue
 if(/^#EXTINF:/i.test(line)){
 const name=line.slice(line.lastIndexOf(',')+1).trim()
 meta={name,group:attr(line,'group-title'),logo:attr(line,'tvg-logo'),id:attr(line,'tvg-id')}
 ua=attr(line,'http-user-agent')||defaultUA;continue}
 const opt=line.match(/^(?:#EXTVLCOPT:http-user-agent|ua)=(.*)$/i)
 if(opt){ua=opt[1].trim();continue}
 if(line.startsWith('#'))continue
 if(meta){add(meta.name,line,meta);meta=null;ua=defaultUA;continue}
 const pos=line.indexOf(',');if(pos<1)continue
 const n=line.slice(0,pos).trim(),urls=line.slice(pos+1).trim()
 if(urls==='#genre#'){group=n;ua=defaultUA;continue}
 for(const u of urls.split(/#(?=[a-z]+:\/\/)/i))add(n,u,{})
 }
 return rows
}
﻿
const clean=s=>String(s||'').replace(/[\r\n"\x00]/g,' ').trim()
class SourceError extends Error{}
async function read(src){
 const h=new Headers(src.headers)
 if(src.ua)h.set('User-Agent',src.ua)
 const signal=AbortSignal.timeout(10000)
 let target=new URL(src.url),r
 for(let hop=0;hop<=3;hop++){
 try{r=await fetch(target.href,{headers:h,redirect:'manual',signal,cache:'no-store'})}
 catch{throw new SourceError(signal.aborted?'读取超时':'源站连接失败，请检查网络或源站访问限制')}
 if(![301,302,303,307,308].includes(r.status))break
 const to=r.headers.get('Location')
 await r.body?.cancel()
 if(!to||hop===3)throw new SourceError('跳转异常，请填写最终列表地址')
 const next=new URL(to,target)
 if(next.origin!==target.origin||next.protocol!=='https:'||next.username||next.password)throw new SourceError('跨域或非 HTTPS 跳转已阻止，请填写可信的最终地址')
 target=next
 }
 if(!r.ok||!r.body)throw new SourceError('HTTP '+r.status+([401,403].includes(r.status)?'，请检查授权与 UA':''))
 const reader=r.body.getReader(),parts=[];let size=0
 while(true){const {done,value}=await reader.read();if(done)break
 size+=value.length;if(size>3000000){await reader.cancel();throw Error('超过 3 MB')}parts.push(value)}
 const s=await new Blob(parts).text()
 if(/^\s*</.test(s))throw new SourceError('源站返回网页，请检查订阅地址与授权')
 if(/#EXT-X-(TARGETDURATION|STREAM-INF)/i.test(s))throw Error('请填频道列表，非单条视频')
 if(!/^\s*[\[{]/.test(s))return parseList(s,target.href,src.ua)
 const j=JSON.parse(s),groups=Array.isArray(j)?j:j.groups||j.lives?.flatMap(x=>x.groups||[])
 if(!groups?.length)throw Error('JSON 需要内嵌频道分组')
 return groups.flatMap(g=>(g.channel||g.channels||[]).flatMap(c=>(c.urls||[c.url]).map(url=>({group:g.name,name:c.name,url,logo:c.logo,id:c.tvgId,ua:c.ua||src.ua}))))
}
export async function merge(config){
 const sources=config.sources.filter(s=>s.enabled),out=[],stats=[],index=new Map(),groups=new Map()
 let i=0,total=0
 async function run(){while(i<sources.length){
 const n=i++,src=sources[n]
 try{const rows=await read(src);out[n]=rows.filter(r=>typeof r.name==='string'&&r.name.trim()&&!/^更新时间/.test(r.name)&&/^https?:\/\//i.test(r.url)&&!/[\r\n]/.test(r.url)).slice(0,5000)
 stats[n]={name:src.name,count:out[n].length,error:out[n].length?'':'未识别频道'}
 }catch(e){stats[n]={name:src.name,count:0,error:e instanceof SourceError?e.message:e instanceof SyntaxError?'JSON 格式异常':/^(HTTP \d+|超过|JSON 需要|请填)/.test(e.message)?e.message:e.name==='TimeoutError'?'读取超时':'请求失败或格式异常'}}}}
 await Promise.all(Array.from({length:Math.min(3,sources.length)},run))
 for(const rows of out)for(const r of rows||[]){
 const name=normal(clean(r.name)),ua=clean(r.ua),id=chanKey(name),key=JSON.stringify([id,ua])
 if(!index.has(key)){
 const group=clean(r.group)||(/^CCTV-/.test(name)?'央视':name.includes('卫视')?'卫视':'其他')
 if(!groups.has(group))groups.set(group,{name:group,channel:[]})
 const c={name,urls:[],ua:ua||undefined,tvgId:clean(r.id)||undefined,logo:/^https?:\/\//.test(r.logo)?clean(r.logo):undefined}
 if(!index.has(id))index.set(id,0)
 const seq=index.get(id)+1;index.set(id,seq);if(seq>1)c.name+=' · '+seq
 groups.get(group).channel.push(c);index.set(key,{c,seen:new Set()})
 }
 const {c,seen}=index.get(key)
 if(!seen.has(r.url)){seen.add(r.url);c.urls.push(r.url);total++}
 c.tvgId||=clean(r.id)||undefined
 }
 return {groups:[...groups.values()],stats,total}
}
export function render(data,format,epg){
 if(format==='json')return JSON.stringify({lives:[{name:'全部直播',groups:data.groups,epg:epg||undefined}]})
 if(format==='groups')return JSON.stringify(data.groups)
 const lines=format==='m3u'?['#EXTM3U'+(epg?' x-tvg-url="'+clean(epg)+'"':'')]:[]
 for(const g of data.groups){
 if(format==='txt')lines.push(g.name+',#genre#')
 for(const c of g.channel){
 if(format==='txt')lines.push(c.name+','+c.urls.join('#'))
 else for(const url of c.urls){
 lines.push('#EXTINF:-1 tvg-id="'+clean(c.tvgId)+'" tvg-logo="'+clean(c.logo)+'" group-title="'+g.name+'",'+c.name)
 if(c.ua)lines.push('#EXTVLCOPT:http-user-agent='+c.ua)
 lines.push(url)
 }
 }}
 return lines.join('\n')+'\n'
}
