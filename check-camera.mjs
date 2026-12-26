import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {extname} from 'node:path';

// Optional browser check. The app and its unit tests do not depend on Playwright.
const {chromium}=createRequire(import.meta.url)(process.env.PW_CORE || 'playwright-core');
const origin='http://127.0.0.1:8100';
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript',
  '.mjs':'text/javascript','.wasm':'application/wasm','.task':'application/octet-stream'};
const fallback=process.argv.includes('--nosimd');
const supplied=process.argv.includes('--supplied');
const gpu=process.argv.includes('--gpu');
const profile=process.argv.includes('--profile');
const loaded=new Set();
let missingModel=false;

// Fulfill requests in memory. No listening server, remote assets or camera permissions.
function serve(route){
  const url=new URL(route.request().url());
  if(url.origin!==origin) return route.abort();
  let file=url.pathname.slice(1)||'index.html';
  if(!/^(index\.html|style\.css|(tracking-worker|app|camera|particles|hand)\.js|vendor\/(vision_bundle[\d.-]*\.mjs|hand_landmarker\.task|wasm\/vision_wasm(_nosimd)?_internal\.(js|wasm)))$/.test(file))
    return route.fulfill({status:404,body:''});
  if(missingModel && file.endsWith('.task')) return route.fulfill({status:404,body:''});
  // Exercise the non-SIMD loader and binary even on a SIMD-capable machine.
  if(fallback) file=file.replace('wasm_internal','wasm_nosimd_internal');
  if(supplied && file==='vendor/vision_bundle-0.10.17.mjs') file='vendor/vision_bundle.mjs';
  loaded.add(file);
  const body=readFileSync(new URL(file,import.meta.url));
  return route.fulfill({contentType:types[extname(file)],body});
}

function syntheticCamera(fps){
  const canvas=document.createElement('canvas');
  canvas.width=640;
  canvas.height=480;
  const ctx=canvas.getContext('2d');
  let timer;
  window.framesSeen=0;
  window.requests=0;
  window.bursts=0;
  // Observe the actual worker. Only pixels are simulated.
  window.Worker=class extends Worker{
    constructor(...args){
      super(...args);
      this.addEventListener('message',({data})=>{
        if(data.ready) window.ready=true;
        if(data.delegate) window.trackingDelegate=data.delegate;
        if(data.error) window.failure=data.error;
        if(!data.aspect) return;
        framesSeen++;
        for(const hand of data.hands) {
          const valid=points=>points?.length===21 && points.every(({x,y,z})=>[x,y,z].every(Number.isFinite));
          if(!valid(hand.landmarks)||!valid(hand.world)||data.aspect!==4/3) window.failure='Invalid landmarks';
        }
      });
    }
  };
  navigator.mediaDevices.getUserMedia=async ({audio})=>{
    requests++;
    if(!window.ready || audio!==false) window.failure='Unexpected camera request';
    window.stream=canvas.captureStream(fps);
    return stream;
  };
  window.feed=pose=>{
    clearInterval(timer);
    const start=framesSeen;
    function draw(){
      ctx.fillStyle='#494d56';
      ctx.fillRect(0,0,640,480);
      if(!pose) return;
      if(Array.isArray(pose)){
        for(let i=0;i<2;i++){
          if(!pose[i]) continue;
          ctx.save();
          ctx.translate(i?482:158,240);
          ctx.scale(i?-.83:.83,.83);
          ctx.translate(-320,-240);
          drawHand(pose[i]);
          ctx.restore();
        }
      } else drawHand(pose);
    }
    function drawHand(pose){
      // Curl gradually to keep the hand visible to the video tracker.
      const progress=pose==='point'?Math.min(.68,(framesSeen-start)/6):1;
      // Tilt the wrist as the knuckles fold. In a flat front view the
      // painted fingers cover one another and hide the shape of the fist.
      const curl=pose==='fist'?Math.min(1,(framesSeen-start)/8):0;
      const points=Hand.demo(0,.68*curl,pose==='three'?-.2:.1-.35*curl,.9*curl,
        pose==='point'?progress:0,+(pose==='pair'),{[pose]:progress})
        .map(([x,y])=>[320+x*76,268-y*76]);
      ctx.lineCap=ctx.lineJoin='round';
      const strokes=[[88,[0,0]],[108,[0,9]],[67,[1,5,9,13,17]],[76,[1,13,17]],[74,[1,13,0]],
        [32,[5,6,7,8]],[32,[9,10,11,12]],[31,[13,14,15,16]],[28,[17,18,19,20]],[40,[1,2,3,4]]];
      for(const [width,ids] of strokes){
        for(let k=0;k<6;k++){
          ctx.strokeStyle='rgb('+(205+k*8)+','+(130+k*8)+','+(95+k*8)+')';
          ctx.lineWidth=width-k*3;
          ctx.beginPath();
          if(ids[0]===0 && ids[1]===0) ctx.moveTo(points[0][0]-14,500);
          for(const id of ids) ctx.lineTo(...points[id]);
          ctx.stroke();
        }
      }
    }
    draw();
    timer=setInterval(draw,Math.floor(1000/fps));
  };
}

const graphics=gpu?['--enable-gpu']:['--use-angle=swiftshader','--enable-unsafe-swiftshader'];
const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE,
  args:[...graphics,'--use-fake-device-for-media-stream']});
try {
  const viewport=profile?{width:1920,height:1080}:{width:800,height:600};
  const page=await browser.newPage({viewport,reducedMotion:process.argv.includes('--motion')?'no-preference':'reduce'});
  const errors=[];
  page.on('pageerror',e=>{if(!errors.includes(e.message)) errors.push(e.message)});
  await page.route('**/*',serve);
  await page.addInitScript(syntheticCamera,profile?30:12);
  await page.goto(origin);
  await page.evaluate(()=>{
    let previous=hands.map(h=>h.life);
    function observe(){
      hands.forEach((h,i)=>{
        if(h.life<previous[i]) bursts++;
        previous[i]=h.life;
      });
      requestAnimationFrame(observe);
    }
    observe();
    feed('open');
  });
  assert.equal(await page.evaluate(()=>Math.max(...hands.map(h=>h.formation))),0);
  await page.mouse.click(400,300);
  await page.waitForFunction(()=>sound && audio.state==='running');
  await page.evaluate(()=>{
    const meter=audio.createAnalyser();
    gain.connect(meter);
    const data=new Float32Array(meter.fftSize);
    window.audible=()=>{
      meter.getFloatTimeDomainData(data);
      return data.some(v=>Math.abs(v)>.001);
    };
  });
  await page.waitForFunction(()=>audible());
  await page.click('#camera');
  if(profile){
    await page.evaluate(()=>{
      const samples={single:[],dual:[],burst:[]};
      let previous,firstDetection;
      // Count submitted frames. Live rendering can deliberately skip a
      // display callback to keep the camera driver responsive.
      const draw=renderer.draw;
      renderer.draw=opts=>{
        const now=last;
        if(framesSeen && !firstDetection) firstDetection=now;
        if(previous && now>previous && state==='live' && hands.some(h=>h.tracking)){
          const group=hands.some(h=>h.life<6)?'burst':hands.every(h=>h.tracking)?'dual':'single';
          samples[group].push(now-previous);
        }
        previous=now;
        return draw(opts);
      };
      window.trackingRate=()=>Number(((framesSeen-1)*1000/(performance.now()-firstDetection)).toFixed(1));
      window.timing=()=>Object.fromEntries(Object.entries(samples).map(([group,data])=>{
        data.sort((a,b)=>a-b);
        const ms=p=>Number(data[Math.floor(p*data.length)]?.toFixed(2));
        return [group,{frames:data.length,median:ms(.5),p95:ms(.95),p99:ms(.99),over16ms:data.filter(t=>t>16.7).length}];
      }));
    });
  }
  async function expectPose(pose,label){
    const start=await page.evaluate(name=>{feed(name);return framesSeen},pose);
    try{
      await page.waitForFunction(({start,label})=>window.failure ||
        (framesSeen>=start+3 && document.querySelector('#status').textContent===label &&
          (label!=='Fist'||hands.some(h=>h.charge>.90))),{start,label},{timeout:gpu && start?16000:55000});
    }catch(error){
      console.error('Expected',label,await page.evaluate(()=>({
        status:document.querySelector('#status').textContent,notice:document.querySelector('#notice span').textContent,
        delegate:window.trackingDelegate,framesSeen,quality,
        timing:window.timing?.(),hands:hands.map(h=>[h.tracking?.name,h.tracking?.side,h.charge,h.grip,h.missing])
      })));
      throw error;
    }
    assert.equal(await page.evaluate(()=>window.failure),undefined);
    console.log(label);
  }
  await expectPose('open','Open hand');
  assert.equal(await page.isVisible('#monitor'),false);
  await page.click('#mirror');
  assert.equal(await page.isVisible('#monitor'),true);
  assert.equal(await page.isVisible('#joints'),true);
  assert(await page.evaluate(()=>{
    const v=document.querySelector('#monitor'),j=document.querySelector('#joints');
    const tip=hands.find(h=>h.tracking).tracking.landmarks[8];
    const pixel=j.getContext('2d').getImageData(tip.x*j.width,tip.y*j.height,1,1).data;
    return v.srcObject===stream && v.muted && v.videoWidth===640 &&
      new DOMMatrix(getComputedStyle(v).transform).a<0 &&
      getComputedStyle(j).transform===getComputedStyle(v).transform &&
      j.width===640 && j.height===480 && pixel[0]>240 && pixel[3]===255;
  }));
  await page.click('#mirror');
  assert.equal(await page.isVisible('#monitor'),false);
  assert.equal(await page.isVisible('#joints'),false);
  assert.equal(await page.evaluate(()=>document.querySelector('#joints').width),0);
  assert.equal(await page.evaluate(()=>requests),1);
  await expectPose('fist','Fist');
  assert(await page.evaluate(()=>hands.some(({rig})=>rig && rig.angles[1]>.45 && rig.angles[5]>.45)));
  await expectPose('open','Open hand');
  await page.waitForFunction(()=>bursts===1);
  await expectPose('fist','Fist');
  await expectPose(null,'Camera on');
  await page.waitForFunction(()=>hands.every(h=>h.formation===0 && h.charge===0));
  await expectPose('open','Open hand');
  await expectPose('point','Point');
  await expectPose('pair','Two fingers');
  await expectPose('open','Open hand');
  await expectPose('three','Three fingers');
  await expectPose('open','Open hand');
  await expectPose('horns','Horns');
  await expectPose('open','Open hand');
  await expectPose('pinch','Pinch');
  assert.equal(await page.evaluate(()=>bursts),1);
  async function checkBoth(poses,names){
    await page.evaluate(poses=>feed(poses),poses);
    try{
      await page.waitForFunction(names=>{
        const seen=hands.filter(h=>h.tracking && !h.missing).map(h=>h.tracking.name).sort();
        return seen.join()===names.join() && hands.every(h=>!h.tracking || h.formation>.9);
      },names.sort(),{timeout:18000});
      console.log('Simultaneous detections',names);
    }catch(e){
      console.error(await page.evaluate(()=>hands.map(h=>[h.tracking?.name,h.tracking?.side,h.formation])));
      throw e;
    }
  }
  await checkBoth(['open','open'],['open','open']);
  await checkBoth(['point','open'],['point','open']);
  await checkBoth(['point','point'],['point','point']);
  await page.waitForFunction(()=>hands.every(h=>h.point>.8));
  if(profile) await page.waitForTimeout(3000);
  await checkBoth(['point',null],['point']);
  await page.waitForFunction(()=>hands.filter(h=>h.formation===0).length===1);
  assert.equal(await page.evaluate(()=>bursts),1);
  assert.equal(await page.evaluate(()=>hands.some(h=>h.tracking?.name==='point')),true);
  assert.equal(await page.locator('#audio').count(),0);
  await page.waitForFunction(()=>sound && audible());
  assert.equal(await page.evaluate(()=>canvas.getContext('webgl2').getError()),0);
  if(profile){
    console.log('Worker results per second with a 30 fps simulated feed',await page.evaluate(()=>[trackingDelegate,trackingRate()]));
    console.log('Frame intervals in ms at 1920x1080',await page.evaluate(()=>timing()));
  }
  await page.click('#mirror');
  await page.click('#camera');
  assert.equal(await page.isVisible('#mirror'),false);
  assert.equal(await page.isVisible('#monitor'),false);
  assert.equal(await page.evaluate(()=>document.querySelector('#monitor').srcObject),null);
  assert(await page.evaluate(()=>stream.getTracks().every(t=>t.readyState==='ended')));
  assert.equal(await page.textContent('#status'),'Camera off');
  await page.waitForFunction(()=>hands.every(h=>h.formation===0));
  assert.equal(await page.evaluate(()=>requests),1);
  console.log('One release burst, none after loss. Stream stopped and idle field restored.');
  console.log([...loaded].filter(f=>f.startsWith('vendor/')));

  await page.goto(origin+'/?preview#demo');
  await page.click('[data-pose=point]');
  await page.waitForSelector('[data-pose=point][aria-pressed=true]');
  await page.click('#settings');
  assert.equal(await page.inputValue('#handSize'),'112');
  await page.fill('#handSize','127');
  await page.waitForFunction(()=>{
    const p=hands[0].pose;
    const link=Math.hypot(...p[5].map((v,i)=>v-p[6][i]));
    return Math.abs(link-.81*.775*1.27)<1e-5;
  });
  await page.click('[type=reset]');
  await page.waitForFunction(()=>options.handSize===1.12);
  await page.keyboard.press('Escape');
  for(const [key,name] of [[5,'vortex'],[6,'pinch'],[7,'three'],[8,'horns'],[9,'thumb']]){
    await page.keyboard.press('Digit'+key);
    await page.waitForFunction(name=>hands[0][name]>.9,name);
  }
  assert.equal(await page.evaluate(()=>canvas.getContext('webgl2').getError()),0);
  console.log('Verified audio output, no sound toggle and explicit preview controls.');
  await page.goto(origin+'/?dual#demo');
  await page.waitForFunction(()=>hands.every(h=>h.formation===1));
  await page.keyboard.press('Digit3');
  await page.waitForFunction(()=>hands.every(h=>h.point>.9));
  await page.keyboard.press('Shift+Digit2');
  await page.waitForFunction(()=>hands[1].charge>.8 && hands[0].charge===0,null,{timeout:55000});
  await page.keyboard.press('Shift+Digit1');
  await page.waitForFunction(()=>hands[1].burst>0 && hands[0].burst===0);
  console.log('Independent preview controls and release.');
  await page.click('#try');
  await page.waitForFunction(()=>!preview && !dualPreview && !location.search && !location.hash);
  await page.click('#play');
  await page.waitForFunction(()=>playing && hands[0].point>.9);
  await page.click('#settings');
  await page.click('#pause');
  const position=await page.evaluate(()=>playhead);
  await page.fill('#density','46');
  assert.equal(await page.evaluate(()=>options.density),.46);
  await page.click('[type=reset]');
  await page.waitForFunction(()=>options.density===.85);
  assert.equal(await page.evaluate(()=>playhead),position);
  await page.click('#pause');
  await page.keyboard.press('Escape');
  await page.waitForFunction(before=>playhead!==before,position);
  await page.setViewportSize({width:390,height:844});
  await page.click('[data-pose=pinch]');
  await page.waitForFunction(()=>!playing && hands[0].pinch>.9);
  assert.equal(await page.evaluate(()=>canvas.getContext('webgl2').getError()),0);
  console.log('Exited dual preview, paused, reset, resumed and interrupted the sequence on a phone layout.');
  await page.setViewportSize(viewport);
  missingModel=true;
  await page.goto(origin);
  await page.click('#camera');
  await page.waitForSelector('#notice:not([hidden])');
  assert.equal(await page.evaluate(()=>requests),0);
  assert.equal(await page.textContent('#status'),'Camera off');
  assert.match(await page.textContent('#notice'),/model/);
  assert.deepEqual(errors,[]);
  console.log('Missing model returned to idle without requesting the camera.');
} finally {
  await browser.close();
}
