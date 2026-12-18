import worker,{Vault} from './worker.mjs'
import {merge} from './merge.mjs'
import assert from 'node:assert/strict'

const root='https://owner.example.com',store=new Map(),storage={get:k=>store.get(k),put:(k,v)=>store.set(k,structuredClone(v)),delete:k=>store.delete(k)}
const env={ADMIN_PASSWORD:crypto.randomUUID(),DATA_KEY:crypto.randomUUID(),LOGIN:{limit:()=>({success:true})},FEED:{limit:()=>({success:true})}}
const vault=new Vault({storage,blockConcurrencyWhile:f=>f()},env)
env.VAULT={get:()=>vault,idFromName:n=>n}
let cookie='',n=0
async function api(path,body,origin=root){
const r=await worker.fetch(new Request(root+path,{method:body?'POST':'GET',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),env)
if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
return r}
const login={user:'admin',password:env.ADMIN_PASSWORD}
assert.equal((await api('/api/config')).status,401)
assert.equal((await api('/api/save',{})).status,401)
assert.equal((await api('/api/login',login,'https://evil.example.org')).status,403)
assert.equal((await api('/api/login',{user:'admin',password:'incorrect'})).status,401)
const r=await api('/api/login',login)
assert.match(r.headers.get('set-cookie'),/Secure; SameSite=Strict/)
const sources=['first','second'].map(name=>({name,ua:'demoUA',url:'https://'+name+'.example.com/abc?secret=privatevalue',headers:{Cookie:'demo-cookie'},enabled:true}))
const d=await (await api('/api/save',{revision:0,sources})).json()
assert.ok(d.token);assert.deepEqual((await (await api('/api/config')).json()).sources,sources)
assert.equal((await api('/api/save',{revision:0,sources})).status,409)
assert.equal((await api('/api/save',{revision:1,sources:[{...sources[0],url:'https://127.0.0.1/'}]})).status,400)
const blob=Buffer.from(store.get('settings').bytes).toString()
for(const x of ['demo-cookie','privatevalue',d.token])assert(!blob.includes(x))
let cookie1=cookie
global.fetch=async (url,opts)=>{
 assert.equal(opts.headers.get('Cookie'),'demo-cookie')
 assert.equal(opts.headers.get('user-agent'),'demoUA')
 const a=url.includes('first')?'a':'b'
 const u='https://stream.example.com/'+a+n
 return new Response(a==='a'?'#EXTM3U\n#EXTINF:-1 tvg-id="a" group-title="新闻",CCTV1高清\n'+u:'新闻,#genre#\nCCTV-1,'+u+'#'+u)
}
const feed='/s/'+d.token+'.'
cookie=''
for(n=1;n<3;n++){
const res=await api(feed+'json')
assert.equal(res.status,200)
const out=await res.text();assert(!out.includes('demo-cookie'));assert(!out.includes('privatevalue'))
const j=JSON.parse(out);assert.equal(j.lives.length,1);const c=j.lives[0].groups[0].channel[0]
assert.equal(c.urls.length,2);assert(c.urls[0].endsWith('a'+n));assert.equal(c.ua,'demoUA')
}
for(const f of ['groups','txt','m3u'])assert.equal((await api(feed+f)).status,200)
cookie=cookie1
const updated=await (await api('/api/rotate',{revision:1})).json()
assert.equal((await api(feed+'json')).status,404)
assert.equal((await api('/api/revoke',{revision:2})).status,200)
assert.equal((await api('/s/'+updated.token+'.json')).status,404)
await api('/api/logout',{});cookie=cookie1;assert.equal((await api('/api/config')).status,401)
env.ADMIN_USERNAME='Owner'
assert.equal((await api('/api/login',login)).status,401)
assert.equal((await api('/api/login',{...login,user:'owner'})).status,401)
assert.equal((await api('/api/login',{...login,user:' Owner '})).status,200)
assert.deepEqual((await (await api('/api/config')).json()).sources,sources)
env.ADMIN_USERNAME='NewName'
assert.equal((await api('/api/config')).status,401)
env.ADMIN_USERNAME='  '
assert.equal((await api('/api/login',login)).status,200)
console.log('PASS custom username / rename / fallback')
console.log('PASS login / encryption / refresh / formats / revoke / logout')

env.ADMIN_PASSWORD='x'
assert.equal((await api('/api/login',{user:'admin',password:'x'})).status,200)
env.ADMIN_PASSWORD=''
assert.equal((await api('/api/login',{user:'admin',password:''})).status,503)
env.ADMIN_PASSWORD=env.DATA_KEY
assert.equal((await api('/api/config')).status,503)
env.ADMIN_PASSWORD='short'
env.DATA_KEY='short-key'
assert.equal((await api('/api/config')).status,503)
console.log('PASS short password / empty password / key restrictions')
const first=sources[0]
let calls=0
global.fetch=async (url,options)=>{
 assert.equal(options.redirect,'manual')
 calls++
 if(calls===1)return new Response(null,{status:302,headers:{Location:'/m/list.m3u'}})
 return new Response('#EXTM3U\n#EXTINF:-1,Demo\nchannel.m3u8')
}
const result=await merge({sources:[first]})
assert.equal(result.groups[0].channel[0].urls[0],'https://first.example.com/m/channel.m3u8')
calls=0
global.fetch=async()=>{calls++;return new Response(null,{status:302,headers:{Location:'https://other.example.com'}})}
assert.match((await merge({sources:[first]})).stats[0].error,/跨域/)
assert.equal(calls,1)
console.log('PASS redirect checks')
