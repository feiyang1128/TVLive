import {merge,render} from './merge.mjs'
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')
const rand=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)))
async function equal(a,b){const x=await digest(a),y=await digest(b);let v=0;for(let i=0;i<32;i++)v|=x[i]^y[i];return v===0}
function response(data,status=200,extra={}){return Response.json(data,{status,headers:{'Cache-Control':'private, no-store',...extra}})}
const error=(msg,status=400)=>response({error:msg},status)
const cookie=(value,ttl)=>({'Set-Cookie':'__Host-session='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+ttl})
const feed=/^\/s\/([a-f0-9]{64})\.(json|groups|txt|m3u)$/
function validUrl(s,host){
 try{const u=new URL(s);return s.length<=8192&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&u.hostname!==host&&/^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname)&&!/[.](local|localhost|internal|home|lan|arpa)$/.test(u.hostname)}
 catch{return false}
}
function valid(d,host){
 if(!Array.isArray(d.sources)||d.sources.length>16||d.epg&&!validUrl(d.epg,host))return false
 return d.sources.every(x=>typeof x.name==='string'&&x.name.trim()&&x.name.length<=100&&validUrl(x.url,host)&&typeof x.enabled==='boolean'&&typeof x.ua==='string'&&x.ua.length<=512&&!/[\r\n]/.test(x.ua)&&x.headers&&Object.getPrototypeOf(x.headers)===Object.prototype&&Object.entries(x.headers).every(([k,v])=>/^(referer|origin|cookie|authorization|accept|accept-language|x-[a-z0-9-]+)$/i.test(k)&&typeof v==='string'&&!/[\r\n]/.test(v)))
}
export class Vault{
 constructor(ctx,env){this.ctx=ctx;this.db=ctx.storage;this.env=env}
 async config(value){
 const key=await crypto.subtle.importKey('raw',await digest(this.env.DATA_KEY),'AES-GCM',false,['encrypt','decrypt'])
 if(value){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(value)))
 await this.db.put('settings',{iv,bytes});return value
 }
 const row=await this.db.get('settings')
 if(!row)return {sources:[],epg:'',revision:0,token:null}
 return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv},key,row.bytes)))
 }
 async fetch(req){
 const u=new URL(req.url),path=u.pathname,m=path.match(feed)
 if(m){
 const d=await this.config()
 if(!d.token||!await equal(m[1],d.token))return error('Not found',404)
 const result=await merge(d)
 if(!result.total)return error('没有可用频道',502)
 const format=m[2]
 return new Response(render(result,format,d.epg),{headers:{'Content-Type':(['groups','json'].includes(format)?'application/json':'text/plain')+'; charset=utf-8','Cache-Control':'private, no-store'}})
 }
 let body={}
 if(req.method==='POST'){
 if(Number(req.headers.get('Content-Length'))>65536)return error('配置超过 64 KB',413)
 const t=await req.text();if(enc.encode(t).length>65536)return error('配置超过 64 KB',413)
 try{body=JSON.parse(t)}catch{return error('无效请求')}
 }
 const username=this.env.ADMIN_USERNAME?.trim()||'admin'
 const sessionId=async token=>hex(await digest(JSON.stringify([token,username,this.env.ADMIN_PASSWORD])))
 if(path==='/api/login'){
 const ok=await equal(String(body.password||''),this.env.ADMIN_PASSWORD)
 if(!ok||typeof body.user!=='string'||body.user.trim()!==username)return error('账号或密码不正确',401)
 const token=rand()
 await this.db.put('session',{id:await sessionId(token),until:Date.now()+3600000})
 return response({ok:true},200,cookie(token,3600))
 }
 const sid=(req.headers.get('Cookie')||'').match(/(?:^|;\s*)__Host-session=([a-f0-9]{64})(?:;|$)/)?.[1]
 const session=await this.db.get('session')
 if(!sid||!session||session.until<=Date.now()||session.id!==await sessionId(sid))return error('请重新登录',401)
 if(path==='/api/logout'){await this.db.delete('session');return response({},200,cookie('',0))}
 if(path==='/api/config')return response(await this.config())
 if(path==='/api/check'){
 const result=await merge(await this.config())
 return response({stats:result.stats,total:result.total,groups:result.groups.map(g=>({name:g.name,channels:g.channel.map(c=>({name:c.name,count:c.urls.length}))}))})
 }
 if(['/api/save','/api/rotate','/api/revoke'].includes(path)){
 return this.ctx.blockConcurrencyWhile(async()=>{
 const d=await this.config()
 if(d.revision!==body.revision)return error('配置已在其他窗口更改，请刷新',409)
 if(path==='/api/save'){
 if(!valid(body,u.hostname))return error('请检查 HTTPS 来源、节目表或请求头格式（最多 16 个来源）')
 d.sources=body.sources.map(({name,url,ua,headers,enabled})=>({name,url,ua,headers,enabled}));d.epg=body.epg||''
 if(!d.revision)d.token=rand()
 }else d.token=path==='/api/rotate'?rand():null
 d.revision++;return response(await this.config(d))
 })
 }
 return error('Not found',404)
 }
}
async function route(req,env){
 const u=new URL(req.url),p=u.pathname
 if(!p.startsWith('/api/')&&!p.startsWith('/s/'))return env.ASSETS.fetch(req)
 if(!env.DATA_KEY||env.DATA_KEY.length<32||!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<16||env.ADMIN_PASSWORD===env.DATA_KEY)return error('请在 Workers 设置两个独立的机密 ADMIN_PASSWORD 和 DATA_KEY',503)
 const isFeed=feed.test(p)
 if(p.startsWith('/s/')&&!isFeed)return error('Not found',404)
 if((isFeed||p==='/api/config')?req.method!=='GET':req.method!=='POST')return error('方法不支持',405)
 if(req.method==='POST'&&(req.headers.get('Origin')!==u.origin||req.headers.get('Content-Type')!=='application/json'))return error('请求来源不允许',403)
 const limiter=p==='/api/login'?env.LOGIN:env.FEED
 if(!(await limiter.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)return error('请求过多，请稍后重试',429)
 return env.VAULT.get(env.VAULT.idFromName('private')).fetch(req)
}
export default {async fetch(req,env){
 let r
 try{r=await route(req,env)}catch{r=error('服务不可用，请核对密钥与存储绑定',503)}
 const h=new Headers(r.headers)
 h.set('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")
 h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','no-referrer')
 h.set('X-Frame-Options','DENY')
 return new Response(r.body,{status:r.status,headers:h})
}}
