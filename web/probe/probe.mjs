import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs';
const { chromium } = createRequire('/scratch/work/mypresenter-domain/apps/myplan/package.json')('@playwright/test');
const D='/scratch/tmp/claude-0/s/310583749201/scratchpad/webprobe/';
const srv=http.createServer((q,r)=>{const f=D+(q.url==='/'?'index.html':q.url.slice(1).split('?')[0]);if(!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.wasm')?'application/wasm':f.endsWith('.html')?'text/html':'application/octet-stream'});r.end(fs.readFileSync(f))}).listen(0,'127.0.0.1');
await new Promise(r=>srv.once('listening',r));
for (const [name,args] of [['T4',['--enable-unsafe-webgpu','--enable-features=Vulkan','--use-angle=vulkan','--ignore-gpu-blocklist','--disable-vulkan-surface','--enable-gpu']],['cpu',['--enable-unsafe-webgpu','--enable-features=Vulkan','--ignore-gpu-blocklist','--use-angle=gl-egl','--no-sandbox','--disable-gpu-sandbox']]]) {
 const b=await chromium.launch({channel:'chrome',args}).catch(()=>chromium.launch({args})); const p=await b.newPage({viewport:{width:1940,height:380}}); const log=[]; p.on('console',m=>log.push(m.text().slice(0,300))); p.on('pageerror',e=>log.push('ERR '+e.message.slice(0,300)));
 await p.goto('http://127.0.0.1:'+srv.address().port+'/'); await p.waitForFunction(()=>window.fail||(window.f&&f.length>5),null,{timeout:15000}).catch(()=>{});
 await p.waitForTimeout(5000);
 console.log(name, JSON.stringify(await p.evaluate(async()=>{const a=navigator.gpu&&await navigator.gpu.requestAdapter();const g=window.f||[];const d=g.slice(1).map((x,i)=>x-g[i]).sort((a,b)=>a-b);const c=(window.cost||[]).slice().sort((a,b)=>a-b);return{gpu:a&&a.info&&(a.info.vendor+' '+a.info.architecture+' '+a.info.description),fail:window.fail,lost:window.lost,shown:window.shown,base:window.base,frames:g.length,ready:Math.round(window.ready),fps:g.length>1?+(1000*(g.length-1)/(g.at(-1)-g[0])).toFixed(1):0,p95:d[Math.floor(d.length*.95)],cpuMs:c[Math.floor(c.length/2)],worst:c.at(-1)}})), log.filter(l=>!l.includes('404')).slice(0,5));
 const sh=await p.evaluate(()=>window.shots||[]); sh.forEach((u,i)=>fs.writeFileSync(D+name+i+'.png',Buffer.from(u.split(',')[1],'base64'))); await b.close();
}
srv.close();
