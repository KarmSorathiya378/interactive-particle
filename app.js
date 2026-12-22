'use strict';
const $=id=>document.getElementById(id);
const canvas=$('scene');
const guide=document.querySelector('dialog');
const hint=$('hint');
const originalHint=Array.from(hint.childNodes);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const options={};
let preview=window.location?.hash==='#demo';
const dualPreview=window.location?.search==='?dual';
// Camera and preview share the same hold time. A tap cannot fire a burst.
const fullChargeSeconds=2.5;
const minimumCharge=.12;
function newHand(){
  return {tracking:null,lastSeen:0,missing:false,rig:null,velocity:[0,0,0],
    pose:Hand.demo(0,0,0,0),trail:new Float32Array(24),hasTrail:false,drift:[0,0,0],origin:[0,0,0],formation:0,
    grip:0,charge:0,orbit:0,heat:0,life:12,burst:0,point:0,pair:0,spin:0};
}
const hands=[newHand(),newHand()];
let state='demo', held=false, space=false, paused=false;
let x=0, y=0, mouseX=0, mouseY=0, time=0, spin=0, last=0, together=0;
let renderer, audio, gain, tone, sound=false;
const poseButtons=Array.from($('poses').children);
const labels={open:'Open hand',fist:'Fist',point:'Point',pair:'Two fingers',free:'Tracking hand'};
let selected='open', activePose='open', otherPose='point';
let quality=1, qualityTarget=1, frameAverage=16, budgetTime=0;


function focusScene(){canvas.focus({preventScroll:true})}
function replay(){
  if(!preview || paused || state!=='demo') return;
  release();
  for(const hand of hands) Object.assign(hand,newHand());
  focusScene();
}
$('replay').onclick=replay;

function selectPose(name) {
  if(!preview || state!=='demo' || paused) return;
  release();
  selected=name;
  hands[0].formation=1;
}
for(const button of poseButtons) button.onclick=event=>{
  selectPose(button.dataset.pose);
  // Keep keyboard and assistive activation in the button's tab sequence.
  if(event.detail>0) focusScene();
};

// A sunflower distribution of silver grains forms the mark.
for (let i=0;i<94;i++) {
  const a=i*2.399963, r=1.91*Math.sqrt(i+1);
  const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');
  dot.setAttribute('cx',r*Math.cos(a));
  dot.setAttribute('cy',r*Math.sin(a));
  dot.setAttribute('r',1.75-i*.011);
  $('mark').append(dot);
}
function notify(message) {
  $('notice').hidden=!message;
  $('notice').firstElementChild.textContent=message||'';
}
function showState() {
  const active=hands.filter(h=>h.tracking);
  const live=active.length===2?'Two hands':active.length?labels[active[0].tracking.name]:'Camera on';
  $('poses').hidden=!preview || state!=='demo' || paused;
  $('replay').hidden=!preview || state!=='demo' || paused;
  $('camera').lastElementChild.textContent={
    demo:'Enable camera',loading:'Cancel',permission:'Cancel',live:'Stop camera'
  }[state];
  $('status').classList.toggle('live',state==='live');
  $('status').textContent={
    demo:paused?'Paused':preview?'Demo mode':'Camera off',loading:'Loading tracker…',permission:'Awaiting access',live
  }[state];
  if(paused) hint.textContent='Motion paused · Resume in settings';
  else if(state==='demo' && !preview) hint.textContent='Enable camera to begin';
  else if(state==='demo' && dualPreview) hint.textContent='1 to 4 for left  /  Shift + 1 to 4 for right';
  else if(state==='demo' && selected==='fist') hint.textContent='Hold to charge / Choose Open to burst';
  else if(state==='demo') hint.replaceChildren(...originalHint);
  else hint.textContent={
    loading:'Loading local hand tracking…',permission:'Allow access to start. Video stays on this device.',
    live:active.length?'Make a fist to gather · Open to scatter':'Raise one or both hands'
  }[state];
}
function lose(h){
  h.tracking=null;
  h.rig=null;
  h.charge=h.orbit=0;
  h.velocity.fill(0);
  h.hasTrail=false;
}
function mode(next,message) {
  state=next;
  held=space=false;
  selected='open';
  for(const h of hands){
    lose(h);
    if(reduced.matches || paused) h.formation=0;
    if(next==='loading') Object.assign(h,newHand());
  }
  if(next==='loading') together=0;
  showState();
  if(paused) paint();
  notify(message);
}
function track(frame){
  const now=performance.now();
  let changed=false;
  for(let i=0;i<2;i++){
    const data=frame?.[i], h=hands[i], old=h.tracking;
    h.missing=!data;
    if(!data){
      if(old && now-h.lastSeen>=160){lose(h);changed=true}
      continue;
    }
    if(!old || data.fresh || data.side!==old.side) lose(h);
    else if(data.rig && old.rig){
      const dt=data.time-old.time;
      for(let j=0;j<3;j++){
        const v=dt>0 && dt<140?(data.rig.anchor[j]-old.rig.anchor[j])*1000/dt:0;
        h.velocity[j]=.38*h.velocity[j]+.62*Hand.clamp(v,-6,6);
      }
    }
    if(old?.name!==data.name) changed=true;
    if(sound && !paused && data.name!==old?.name && (data.name==='point' || data.name==='pair')){
      tone.ping(data.name,data.pose[9][0]*.42);
    }
    h.lastSeen=now;
    h.tracking=data;
  }
  if(changed) showState();
}
const camera=createCamera(mode,track);
$('camera').onclick=()=>{
  if(camera.active) camera.stop();
  else {
    if(preview) {
      preview=false;
      history.replaceState(null,'',location.pathname);
    }
    setPaused(false);
    camera.start();
  }
};
function release() {held=space=false}
function pointer(event) {
  const width=Math.min(1,innerWidth/660);
  mouseX=(event.clientX/innerWidth*2-1)*width;
  mouseY=1-event.clientY/innerHeight*2;
}
canvas.onpointermove=pointer;
canvas.onpointerdown=e=>{
  if(!e.isPrimary || e.button!==0) return;
  if(!$('panel').hidden) return panel(false);
  if(!preview || state!=='demo' || paused) return;
  if(selected==='fist') selected='open';
  hands[0].formation=1;
  focusScene();
  pointer(e);
  canvas.setPointerCapture(e.pointerId);
  held=true;
};
canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>{
  if(!e.isPrimary) return;
  held=false;
  if(e.pointerType==='touch') mouseX=mouseY=0;
};
canvas.onpointerleave=()=>{if(!held) mouseX=mouseY=0};
canvas.oncontextmenu=e=>e.preventDefault();
window.onblur=release;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !$('panel').hidden) return panel(false);
  if(!preview || guide.open || state!=='demo' || e.altKey || e.ctrlKey || e.metaKey || e.target.closest('input')) return;
  if(e.key==='Escape' && e.target.closest('button')) focusScene();
  if(e.code==='KeyR' && !e.repeat) replay();
  const digit=e.code.startsWith('Digit')?e.code.slice(5):e.key;
  if(/^[1-4]$/.test(digit) && !e.repeat && !paused) {
    const chosen=poseButtons[Number(digit)-1].dataset.pose;
    if(dualPreview && e.shiftKey) otherPose=chosen;
    else selectPose(chosen);
    focusScene();
  }
  if(e.code==='Space' && !paused && !e.target.closest('button')) {
    hands[0].formation=1;
    if(selected==='fist') selected='open';
    space=true;
    e.preventDefault();
  }
});
document.addEventListener('keyup',e=>{if(e.code==='Space') space=false});
function panel(open){
  $('panel').hidden=!open;
  $('settings').setAttribute('aria-expanded',String(open));
  if(!open) $('settings').focus({preventScroll:true});
}
$('settings').onclick=()=>panel($('panel').hidden);
document.addEventListener('pointerdown',e=>{
  if(!$('panel').hidden && !e.target.closest('#settings,#panel,canvas')) panel(false);
});
$('help').onclick=()=>{release();guide.showModal()};
guide.querySelector('button').onclick=()=>guide.close();
guide.onclick=e=>{if(e.target===guide && !guide.matches(':hover')) guide.close()};
$('notice').querySelector('button').onclick=()=>notify();
$('panel').querySelector('button').onclick=()=>panel(false);
function readSettings(){
  for (const slider of document.querySelectorAll('input')) {
    options[slider.id]=slider.valueAsNumber/100;
    slider.previousElementSibling.value=slider.value+'%';
  }
  if(paused) paint();
}
document.querySelector('form').onreset=()=>requestAnimationFrame(readSettings);
document.querySelector('form').oninput=readSettings;
function setPaused(value){
  paused=value;
  $('pause').textContent=paused?'Resume motion':'Pause motion';
  showState();
  canvas.style.cursor=paused||!preview?'default':'';
  if(paused) {release();for(const h of hands) h.charge=0;}
  syncVolume();
}
$('pause').onclick=()=>setPaused(!paused);
function toggleIcon(id,active,name){
  const el=$(id);
  el.setAttribute('aria-pressed',String(active));
  el.setAttribute('aria-label',name);
  el.title=name;
}
$('full').hidden=!document.fullscreenEnabled;
$('full').onclick=async()=>{
  try{
    if(document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {notify('Fullscreen is unavailable here. Open the page in its own tab and try again.')}
};
let hideTimer;
function revealControls(){
  clearTimeout(hideTimer);
  document.documentElement.classList.remove('immersive');
  if(document.fullscreenElement) hideTimer=setTimeout(()=>document.documentElement.classList.add('immersive'),2200);
}
document.onfullscreenchange=()=>{
  revealControls();
  const full=!!document.fullscreenElement;
  toggleIcon('full',full,full?'Exit fullscreen':'Enter fullscreen');
};

for(const event of ['pointermove','keydown','pointerdown']){
  window.addEventListener(event,()=>{if(document.fullscreenElement) revealControls()});
}

// All voices stay local and muted until an explicit user gesture.
function syncVolume(){
  if(gain) gain.gain.setTargetAtTime(sound&&!paused&&!document.hidden ? .21:0,audio.currentTime,.055);
}
function soundscape(){
  gain=audio.createGain();
  gain.gain.value=0;
  gain.connect(audio.destination);
  const noise=audio.createBuffer(1,audio.sampleRate*3,audio.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
  const wind=audio.createBufferSource();
  wind.buffer=noise;
  wind.loop=true;
  const filter=audio.createBiquadFilter();
  filter.type='lowpass';
  filter.frequency.value=150;
  const rush=audio.createGain();
  rush.gain.value=.6;
  wind.connect(filter).connect(rush).connect(gain);
  wind.start();
  const drones=[49,51.5,98].map(hz=>{
    const o=audio.createOscillator(),level=audio.createGain();
    level.gain.value=.045;
    o.frequency.value=hz;
    o.connect(level).connect(gain);
    o.start();
    return {o,level,hz};
  });
  function strike(hz,volume,duration,fall=1,pan=0,delay=0){
    const t=audio.currentTime+delay, voice=audio.createOscillator(),env=audio.createGain();
    voice.frequency.setValueAtTime(hz,t);
    voice.frequency.exponentialRampToValueAtTime(hz*fall,t+duration*.7);
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(volume,t+.007);
    env.gain.exponentialRampToValueAtTime(.0001,t+duration);
    const stereo=audio.createStereoPanner();
    stereo.pan.value=Hand.clamp(pan,-1,1);
    voice.connect(env).connect(stereo).connect(gain);
    voice.start(t);
    voice.stop(t+duration);
  }
  let next=0;
  function update(){

    const t=audio.currentTime;
    let heat=0,impact=0,movement=0,lift=0,focus=0;
    for(const h of hands){
      heat=Math.max(heat,h.heat);
      impact=Math.max(impact,h.burst*h.life*Math.exp(1-h.life));
      movement=Math.max(movement,Math.min(1,Math.hypot(...h.drift)*3));
      lift=Math.max(lift,4*h.formation*(1-h.formation));
      focus+=h.point+h.pair;
      if(h.life===0 && h.burst>0){
        const pan=h.origin[0]*.4;
        strike(136,.47*Math.sqrt(h.burst),.86,.26,pan);
        strike(1281,.10*Math.sqrt(h.burst),.69,1,pan);
        // A short spray of struck-metal partials spreads from the release.
        for(let j=0;j<7;j++){
          strike(1480+Math.random()*3100,.036*h.burst/(1+.24*j),.13+.028*j,.994,
            pan+Math.sin(j*3.7)*j*.135,.024*j+.009*j*j);
        }
      }
    }
    filter.frequency.setTargetAtTime(180+lift*850+movement*490+heat*610+impact*1900,t,.06);
    rush.gain.setTargetAtTime(.7+lift*.5+impact*.52,t,.065);
    const formation=Math.max(hands[0].formation,hands[1].formation);
    for(const {o,level,hz} of drones){
      o.frequency.setTargetAtTime(hz*(1+.49*heat+.023*Math.sin(t+hz)),t,.09);
      level.gain.setTargetAtTime(.035+.08*heat+.03*formation,t,.08);
    }
    if(t>next){
      const hz=[854,1139,1281,1708,1920][Math.floor(Math.random()*5)];
      const source=hands[1].formation>0 && (!hands[0].formation || Math.random()<.5)?hands[1]:hands[0];
      strike(hz,.068+.05*heat,.54,1,source.pose[9][0]*.4);
      strike(hz*2.71,.023,.22);
      next=t+(.55+Math.random()*1.65)/(1+movement+focus+2*heat);
    }
  }
  let lastPing=-1;
  update.ping=(name,pan)=>{
    if(audio.currentTime-lastPing<.18) return;
    lastPing=audio.currentTime;
    const hz=name==='point'?1320:990;
    strike(hz,.10,.52,.985,pan);
    strike(hz*2.68,.028,.29,.96,pan);
  };
  return update;
}
let soundFailed=false;
function startSound(){try{if(soundFailed)return;if(!audio){audio=new AudioContext();tone=soundscape()}sound=true;syncVolume();if(audio.state!=='running') audio.resume().catch(()=>{})}catch{soundFailed=true;notify('Sound is unavailable in this browser.')}}
startSound();
window.addEventListener('pointerdown',startSound);
window.addEventListener('pointerup',startSound);
window.addEventListener('keydown',startSound);
const glows=hands.map(()=>{
  const glow=document.createElement('div');
  glow.className='glow';
  canvas.before(glow);
  return glow;
});
function paint(elapsed=0){
  if(!renderer) return;
  const positions=renderer.draw({hands,time,spin,metal:options.metal,
    density:options.density*quality,quality,together,elapsed});
  for(let i=0;i<2;i++){
    const h=hands[i], glow=glows[i];
    const [cx,cy]=positions[i];
    glow.style.transform='translate3d('+cx+'vw,'+cy+'vh,0) translate(-50%,-50%)';
    glow.style.opacity=Math.min(1,h.heat*.92+h.burst*h.life*Math.exp(1-h.life))*h.formation;
  }
}

function advanceHand(h,i,demo,now,dt,ease,speed,holdTime){
  const data=h.tracking, visible=demo || !!data;
  const duration=demo ? 1.65 : visible ? .54 : .68;
  h.formation=reduced.matches?Number(visible):Hand.clamp(h.formation+(visible?dt:-dt)/duration);
  h.spin+=dt*options.speed*speed*(1+h.heat*1.7);
  const name=data?.name || (demo?(i?otherPose:held||space?'fist':selected):'open');
  if(demo && !i && activePose!==name){
    activePose=name;
    for(const b of poseButtons) b.setAttribute('aria-pressed',String(b.dataset.pose===name));
    showState();
  }
  const target=data?.grip ?? Number(name==='fist');
  const follow=ease(16);
  h.grip+=(target-h.grip)*follow;
  h.point+=(Number(name==='point')-h.point)*follow;
  h.pair+=(Number(name==='pair')-h.pair)*follow;
  h.life=Math.min(12,h.life+dt*3.15);
  const closed=visible && name==='fist';
  h.orbit+=(Number(closed)-h.orbit)*ease(closed?7:12);
  if(visible && !h.missing){
    if(closed && h.grip>.65) h.charge=Math.min(1,h.charge+holdTime/fullChargeSeconds);
    if(h.charge && (demo || name==='open') && target<.28 && h.grip<.57){
      if(h.charge>=minimumCharge && options.strength>0){
        h.burst=h.charge**1.35*options.strength*(reduced.matches ? .22 : 1);
        h.origin=Hand.blend(h.pose[0],h.pose[9],.54);
        h.life=0;
      }
      h.charge=0;
    } else if(!demo && (name==='point' || name==='pair')) h.charge=Math.max(0,h.charge-dt*3);
    else if(name==='free') h.charge=Math.max(0,h.charge-dt*.63);
  }
  const energy=h.charge*(.4+.6*h.charge);
  h.heat+=(energy-h.heat)*ease(energy>h.heat?13:5.5);
  const previous=h.pose;
  let goal=null;
  if(data?.rig){
    const motion=h.rig?Math.hypot(...h.rig.anchor.map((v,j)=>v-data.rig.anchor[j])):1;
    // A short, bounded look-ahead bridges display frames between camera samples.
    const lead=h.missing || reduced.matches?0:Hand.clamp((now-h.lastSeen+10)*.001,0,.04);
    const targetRig={...data.rig,anchor:data.rig.anchor.map((v,j)=>v+h.velocity[j]*lead)};
    h.rig=Hand.follow(h.rig,targetRig,ease(18+26*Hand.smooth(motion/.27)));
    goal=Hand.articulate(h.rig);
  } else if(data) goal=data.pose;
  else if(demo) goal=Hand.demo(time,h.grip,x*1.85,y,h.point,h.pair);
  if(goal){
    if(demo || data?.rig || together>0){
      const anchor=Hand.blend(goal[0],goal[9],.54);
      const width=window.innerWidth||1200, height=window.innerHeight||800;
      const narrow=width<height;
      const scale=(h.rig?.size??1)*(.775-together*(narrow ? .24 : .09));
      const extent=Math.max(2.56,3.41*width/height);
      const margin=Math.min(1.72*scale,extent*.67);
      const offset=demo?(i?1:-1)*(narrow?1.18:1.58)*together:anchor[0]*(1+.34*together);
      const dx=Hand.clamp(offset,margin-extent,extent-margin);
      const flip=demo && i?-1:1;
      // Preview from an oblique angle. Live poses retain the measured roll.
      const roll=demo ? (.28+.57*h.point+.28*h.pair)*(1-.86*together) : 0;
      const cos=Math.cos(roll),sin=Math.sin(roll);
      const cy=anchor[1]-.15-(demo?.29*h.point*(1-together):0);
      h.pose=goal.map(([a,b,c])=>{
        const u=(a-anchor[0])*scale,v=(b-anchor[1])*scale;
        return [dx+(u*cos-v*sin)*flip,cy+u*sin+v*cos,c*scale];
      });
      h.pose.sign=(goal.sign||1)*flip;
    } else h.pose=goal;
  }
  // Cascaded low-pass samples describe a curved wake even when camera and
  // display rates differ. On reacquisition all taps start at the new hand.
  if(visible){
    const alpha=h.hasTrail?ease(28):1;
    for(let k=0;k<24;k++){
      const sample=k<3?h.pose[9][k]:h.trail[k-3];
      h.trail[k]+=alpha*(sample-h.trail[k]);
    }
    h.hasTrail=true;
  }
  for(let j=0;j<3;j++){
    const delta=visible && h.formation>.1?(h.pose[9][j]-previous[9][j])/Math.max(dt,.008):0;
    h.drift[j]+=(Hand.clamp(delta*.082,-.68,.68)-h.drift[j])*ease(7);
  }
}
function animate(now){
  requestAnimationFrame(animate);
  const elapsed=now-last;
  const dt=Math.min(.06,elapsed*.001);
  last=now;
  if(paused || document.hidden) return;
  // Adjust only after sustained pressure. Keep the same prefix of seeded grains.
  if(elapsed>0) {
    frameAverage+=(Math.min(elapsed,60)-frameAverage)*(1-Math.exp(-dt*3));
    budgetTime+=dt;
    if(budgetTime>.55) {
      if(frameAverage>42) qualityTarget=Math.max(.32,qualityTarget-.18);
      else if(frameAverage>22) qualityTarget=Math.max(Math.min(.50,qualityTarget),qualityTarget-.1);
      else if(frameAverage<17.5) qualityTarget=Math.min(1,qualityTarget+.05);
      budgetTime=0;
    }
  }
  const ease=k=>1-Math.exp(-k*dt);
  quality+=(qualityTarget-quality)*ease(10);
  if(Math.abs(qualityTarget-quality)<.0001) quality=qualityTarget;
  const speed=reduced.matches ? .16:1;
  for(const h of hands){
    if(h.tracking && now-h.lastSeen>(h.missing?160:quality<.5?1500:900)){
      lose(h);
      showState();
    }
  }
  const demo=preview && state==='demo';
  const both=Number(demo?dualPreview:hands.every(h=>h.tracking));
  together+=(both-together)*(reduced.matches?1:ease(9));
  if(Math.abs(together-both)<.001) together=both;
  time+=dt*speed;
  spin+=dt*options.speed*speed;
  x+=(mouseX-x)*ease(14);
  y+=(mouseY-y)*ease(14);
  for(let i=0;i<2;i++) advanceHand(hands[i],i,demo && (!i || dualPreview),now,dt,ease,speed,Hand.clamp(elapsed*.001,0,.25));
  if(sound) tone();
  paint(dt);
}
function shutdown(){
  release();
  if(camera.active) camera.stop();
  syncVolume();
}
window.addEventListener('pagehide',shutdown);
document.addEventListener('visibilitychange',()=>{if(document.hidden) shutdown();else syncVolume()});
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();
  setPaused(true);
  shutdown();
  notify('Graphics interrupted. Waiting for the browser to restore the scene.');
});
canvas.addEventListener('webglcontextrestored',()=>{
  renderer=Particles.create(canvas);
  notify();
  setPaused(false);
});
readSettings();
showState();
try {
  renderer=Particles.create(canvas);
  window.addEventListener('resize',()=>{renderer.resize();paint()});
  requestAnimationFrame(animate);
} catch(e) {
  console.error(e);
  notify('The scene needs WebGL 2. Enable graphics acceleration or try a different browser.');
  $('camera').hidden=true;
  $('poses').hidden=true;
  $('replay').hidden=true;
  $('status').textContent='Graphics unavailable';
  hint.hidden=true;
}
