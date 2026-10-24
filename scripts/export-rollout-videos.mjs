// Render the website's real recorded frames, inset, and trace on the same episode clock.
// Start a local HTTP server at SITE_URL and Chrome with CDP_PORT before running.
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const site=process.env.SITE_URL || 'http://127.0.0.1:8771';
const port=process.env.CDP_PORT || '9232';
fs.mkdirSync('build',{recursive:true});
fs.writeFileSync('build/export-rollouts.html',`<!doctype html><meta charset="utf-8"><base href="/"><link rel="stylesheet" href="static/css/index.css"><style>
body{padding:0;margin:0;max-width:none;width:1000px;background:#fafaf7;font-size:20px}#export{width:1000px;padding:20px}h1{font-size:26px;margin:0 0 12px;text-align:center}.rollout-tabs,.rollout-controls,.rollout-chips,.rollout-message,.rollout-downloads{display:none!important}.rollout-explorer{border:0}.rollout-body{gap:24px;padding:0}.rollout-chart{padding:12px 0 0}.rollout-chart-title{min-height:29px}.rollout-chart svg{margin:0}.rollout-stage{border-radius:0}
</style><div id="export"><h1 id="title"></h1><div data-rollouts="ant,ant_soccer,builderbench,craftax" data-view="explorer"></div></div><script>window.IntersectionObserver=undefined;</script><script src="static/media/rollouts/manifest.js"></script><script src="static/js/rollout-player.js"></script>`);
const tab=await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(site+'/build/export-rollouts.html')}`,{method:'PUT'})).json();
const ws=new WebSocket(tab.webSocketDebuggerUrl);await once(ws,'open');
let seq=0;const pending=new Map();ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const run=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
await send('Page.enable');await send('Page.bringToFront');await send('Emulation.setDeviceMetricsOverride',{width:1000,height:1100,deviceScaleFactor:1,mobile:false});
for(let i=0;i<100;i++){if(await run('Boolean(window.RolloutPlayer?.instances.length)'))break;await new Promise(r=>setTimeout(r,100));}
await run(`window.p=RolloutPlayer.instances[0];p.manualPause=true;window.videoCanvas=document.createElement('canvas');videoCanvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain';p.stage.insertBefore(videoCanvas,p.hold);document.fonts.ready.then(()=>true)`);
const manifest={source:'static/media/rollouts/manifest.js',units:'nats',videos:[]};
for(const key of ['ant','ant_soccer','builderbench','craftax']){
 const info=await run(`(async()=>{p.selectEnvironment(${JSON.stringify(key)});p.manualPause=true;p.video.preload='auto';p.video.load();await p.waitForVideo('loadeddata',()=>p.video.readyState>=2);return {title:p.rollout.title,steps:p.timeline.variant.frameSteps,switchStep:p.rollout.switchStep,fps:p.timeline.variant.fps,speed:p.rollout.stepsPerSecond||p.manifest.stepsPerSecond};})()`);
 const stepDelta=info.steps[1]-info.steps[0];const fps=info.speed/stepDelta;
 for(const phase of ['before-pause','after-pause']){
  const indices=info.steps.map((step,i)=>({step,i})).filter(f=>phase==='before-pause'?f.step<=info.switchStep:f.step>=info.switchStep);
  await run(`document.getElementById('title').textContent=${JSON.stringify(info.title+' · '+(phase==='before-pause'?'Potential policy':'Skills'))}`);
  const bounds=await run(`(()=>{const r=document.getElementById('export').getBoundingClientRect();return {x:0,y:0,width:1000,height:Math.ceil(r.height/2)*2,scale:1}})()`);
  const dest=`static/media/downloads/${key}-${phase}.mp4`;
  const ff=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',dest]);
  let err='';ff.stderr.on('data',d=>err+=d);const finished=once(ff,'close');
  for(const {step,i} of indices){
   await run(`(async()=>{p.timeline.seek(${step});p.update();const t=${(i+0.05)/info.fps};if(Math.abs(p.video.currentTime-t)>0.00001){await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Video seek timeout')),10000);p.video.addEventListener('seeked',()=>{clearTimeout(timer);resolve();},{once:true});p.video.currentTime=t;});}videoCanvas.width=p.video.videoWidth;videoCanvas.height=p.video.videoHeight;videoCanvas.getContext('2d').drawImage(p.video,0,0);if(!p.hold.hidden)await p.hold.decode();await Promise.all([...p.root.querySelectorAll('img')].filter(x=>x.src).map(x=>x.decode().catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true;})()`);
   const shot=await send('Page.captureScreenshot',{format:'png',clip:bounds,captureBeyondViewport:true});const data=Buffer.from(shot.data,'base64');
   if(i===indices[0].i||i===indices.at(-1).i)fs.writeFileSync(`build/${key}-${phase}-${i}.png`,data);
   if(!ff.stdin.write(data))await once(ff.stdin,'drain');
  }
  ff.stdin.end();const [code]=await finished;if(code)throw Error(err);
  manifest.videos.push({environment:key,phase,file:dest,fps,frames:indices.length,startStep:indices[0].step,endStep:indices.at(-1).step,width:bounds.width,height:bounds.height});
  console.log(dest,indices.length,'frames');
 }
}
fs.writeFileSync('static/media/downloads/manifest.json',JSON.stringify(manifest,null,2)+'\n');ws.close();
