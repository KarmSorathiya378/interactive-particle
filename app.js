'use strict';
const $=id=>document.getElementById(id);
const canvas=$('scene');
const guide=document.querySelector('dialog');
const hint=$('hint');
const originalHint=Array.from(hint.childNodes);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const options={};
let preview=window.location?.hash==='#demo';
let dualPreview=preview && window.location?.search==='?dual';
let playing=preview && window.location.search==='?sequence', playhead=0;
// These are gesture cues, in seconds. The preview uses the very same rig,
// springs, particle integrator and sound synthesis as live input.
const score=[
  [0,'point'],[1.74,'pair'],[3.84,'fist'],[7.06,'open'],
  [9.38,'thumb'],[12.30,'open'],[14.42,'pair'],[16.04,'point'],
  [17.46,'open'],[18.42,'vortex'],[21.65,'rest']
];
// Camera and preview share the same hold time. A tap cannot fire a burst.
const fullChargeSeconds=2.5;
const minimumCharge=.12;
function newHand(){
  return {tracking:null,lastSeen:0,pendingSince:null,missing:false,rig:null,velocity:[0,0,0],
    pose:Hand.demo(0,0,0,0),trail:new Float32Array(24),hasTrail:false,drift:[0,0,0],origin:[0,0,0],formation:0,
    grip:0,charge:0,orbit:0,heat:0,life:12,burst:0,point:0,pair:0,spin:0,
    pinch:0,three:0,horns:0,thumb:0,spread:0,spreadTime:0,vortex:0};
}
const hands=[newHand(),newHand()];
if(playing) Object.assign(hands[0],{formation:1,point:1});
let state='demo', held=false, space=false, paused=false;
let x=0, y=0, mouseX=0, mouseY=0, time=0, spin=0, last=0, together=0;
let renderer, audio, gain, tone, sound=false;
const poseButtons=Array.from($('poses').children);
const labels={open:'Open hand',fist:'Fist',point:'Point',pair:'Two fingers',free:'Tracking hand',
  thumb:'Thumb up',pinch:'Pinch',three:'Three fingers',horns:'Horns',vortex:'Vortex',rest:'Settling'};
const descriptions={
  point:'Point to steer the stream',pair:'Two fingers weave the strands',
  thumb:'Thumb up to charge',fist:'Hold a fist to charge',open:'Spread all five fingers for a vortex',
  pinch:'Touch thumb and index to hold a planet',three:'Raise the first three fingers for a knot',
  horns:'Raise index and little finger for infinity',vortex:'Relax your hand to return',rest:'Let the particles settle'
};
let selected='open', activePose='open', otherPose='point';
let quality=1, qualityTarget=1, frameAverage=16, budgetTime=0;
let trackingDelay=0, reserveCameraTime=false;


function focusScene(){canvas.focus({preventScroll:true})}
function stopSequence(){
  if(!playing) return;
  playing=false;
  if(selected==='rest') selected='open';
  showState();
}
function replay(){
  if(!preview || paused || state!=='demo') return;
  stopSequence();
  release();
  for(const hand of hands) Object.assign(hand,newHand());
  focusScene();
}
$('replay').onclick=replay;
$('play').onclick=()=>{
  if(playing) stopSequence();
  else {
    release();
    preview=playing=true;
    playhead=0;
    selected=score[0][1];
    Object.assign(hands[0],newHand(),{formation:1,point:1});
    showState();
  }
  focusScene();
};
$('try').onclick=()=>{
  release();
  preview=!preview;
  playing=dualPreview=false;
  selected='open';
  for(const h of hands) h.charge=0;
  if(!preview && window.location.hash==='#demo') history.replaceState(null,'',location.pathname);
  showState();
  focusScene();
};

function selectPose(name) {
  if(!preview || state!=='demo' || paused) return;
  stopSequence();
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
  const h=active[0];
  const live=active.length===2?'Two hands':h?labels[h.vortex>.5?'vortex':h.tracking.thumb?'thumb':h.tracking.name]:'Camera on';
  $('poses').hidden=!preview || state!=='demo' || paused;
  $('replay').hidden=!preview || state!=='demo' || paused;
  $('try').hidden=state!=='demo' || paused;
  $('play').hidden=$('try').hidden || dualPreview;
  $('play').classList.toggle('intro',!preview && state==='demo' && !paused);
  $('mirror').hidden=state!=='live' || paused;
  if($('mirror').hidden) showCameraPreview(false);
  $('try').textContent=preview?'Exit preview':'Try gestures';
  toggleIcon('play',playing,playing?'Stop sequence':'Play sequence');
  $('camera').lastElementChild.textContent={
    demo:'Enable camera',loading:'Cancel',warming:'Cancel',permission:'Cancel',live:'Stop camera'
  }[state];
  $('status').classList.toggle('live',state==='live');
  $('status').textContent={
    demo:paused?'Paused':playing?labels[selected]:preview?'Demo mode':'Camera off',
    loading:'Loading tracker…',warming:'Preparing GPU…',permission:'Awaiting access',live
  }[state];
  if(paused) hint.textContent='Motion paused · Resume in settings';
  else if(state==='demo' && !preview) hint.textContent='Enable camera to begin';
  else if(playing) hint.textContent=descriptions[selected];
  else if(state==='demo' && dualPreview) hint.textContent='1–9 left hand  /  Shift + 1–9 right hand';
  else if(state==='demo' && (selected==='fist' || selected==='thumb')) hint.textContent='Choose Open to release the burst';
  else if(state==='demo' && selected!=='open') hint.textContent=descriptions[selected];
  else if(state==='demo') hint.replaceChildren(...originalHint);
  else hint.textContent={
    loading:'Loading local hand tracking…',warming:'Preparing hand tracking before camera access',
    permission:'Allow access to start. Video stays on this device.',
    live:!h?'Raise one or both hands':active.some(hand=>hand.tracking.cropped)?'Keep wrists and fingertips in view':
      h.vortex>.5?descriptions.vortex:
      h.tracking.name==='fist'?'Open your hand to release':descriptions[h.tracking.name]||'Make a fist to charge'
  }[state];
}
function lose(h){
  h.tracking=null;
  h.pendingSince=null;
  h.rig=null;
  h.charge=h.orbit=h.spreadTime=0;
  h.velocity.fill(0);
  h.hasTrail=false;
}
function mode(next,message) {
  state=next;
  trackingDelay=0;
  reserveCameraTime=false;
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
function track(frame,delay=0){
  const now=performance.now();
  // The tracker and the renderer can compete for the same GPU. Watch
  // capture-to-result delay rather than guessing from display speed.
  if(delay>0){
    trackingDelay+=(Math.min(delay,120)-trackingDelay)*.16;
    if(trackingDelay>44) reserveCameraTime=true;
    else if(trackingDelay<27) reserveCameraTime=false;
  }
  let changed=false;
  for(let i=0;i<2;i++){
    const data=frame?.[i], h=hands[i], old=h.tracking;
    h.missing=!data;
    if(!data){
      h.pendingSince=null;
      if(old && now-h.lastSeen>=160){lose(h);changed=true}
      continue;
    }
    // A partially obscured hand can briefly be detected twice. Let the
    // first hand respond immediately and confirm a new second hand over
    // several samples before moving the entire field into two-hand mode.
    if(!old && data.time!=null && frame[1-i] && hands[1-i].tracking){
      if(h.pendingSince==null || data.fresh) h.pendingSince=data.time;
      if(data.time-h.pendingSince<80) continue;
    }
    if(!old || data.fresh) lose(h);
    else if(data.rig && old.rig){
      const dt=data.time-old.time;
      for(let j=0;j<3;j++){
        const v=dt>0 && dt<140?(data.rig.anchor[j]-old.rig.anchor[j])*1000/dt:0;
        h.velocity[j]=.38*h.velocity[j]+.62*Hand.clamp(v,-6,6);
      }
    }
    if(old?.name!==data.name || old?.thumb!==data.thumb || old?.cropped!==data.cropped) changed=true;
    if(sound && !paused && data.name!==old?.name && ['point','pair','pinch','three','horns'].includes(data.name)){
      tone.ping(data.name,data.pose[9][0]*.42);
    }
    h.lastSeen=now;
    h.tracking=data;
  }
  if(changed) showState();
  if(!$('monitor').hidden) drawJoints();
}
// Preview the same muted stream the worker reads. Mirroring only affects
// its presentation, so the landmark coordinates stay in the camera frame.
function showCameraPreview(show){
  $('framing').hidden=!show;
  $('monitor').hidden=!show;
  if(show) drawJoints();
  else if($('joints').width) $('joints').width=0;
  toggleIcon('mirror',show,show?'Hide camera preview':'Show camera preview');
}
// Only the optional preview draws sensor landmarks. The 3D scene uses the
// fitted skeleton. Both overlay and video use the same mirrored object fit.
function drawJoints(){
  const video=$('monitor'),overlay=$('joints');
  if(!video.videoWidth || !video.videoHeight) return;
  const w=Math.round(480*video.videoWidth/video.videoHeight),h=480;
  if(overlay.width!==w || overlay.height!==h){overlay.width=w;overlay.height=h}
  const ctx=overlay.getContext('2d');
  if(!ctx) return;
  ctx.clearRect(0,0,w,h);
  ctx.lineJoin=ctx.lineCap='round';
  for(const hand of hands){
    const p=hand.tracking?.landmarks;
    if(!p || hand.missing) continue;
    ctx.beginPath();
    for(const chain of [[0,1,2,3,4],[0,5,9,13,17,0],[5,6,7,8],[9,10,11,12],[13,14,15,16],[17,18,19,20]]){
      ctx.moveTo(p[chain[0]].x*w,p[chain[0]].y*h);
      for(const i of chain) ctx.lineTo(p[i].x*w,p[i].y*h);
    }
    ctx.lineWidth=6;ctx.strokeStyle='#1511198c';ctx.stroke();
    ctx.lineWidth=2.6;ctx.strokeStyle='#ffffffd9';ctx.stroke();
    p.forEach(({x,y},i)=>{
      const tip=i>0 && i%4===0;
      ctx.beginPath();
      ctx.arc(x*w,y*h,tip?7.4:4.4,0,2*Math.PI);
      ctx.strokeStyle='#1e1816bb';ctx.stroke();
      ctx.fillStyle=tip?'#ffb469':'#fff';ctx.fill();
    });
  }
}
$('mirror').onclick=()=>showCameraPreview(state==='live' && !paused && $('monitor').hidden);
const camera=createCamera(mode,track,$('monitor'));
$('camera').onclick=()=>{
  if(camera.active) camera.stop();
  else {
    if(preview) {
      preview=playing=dualPreview=false;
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
  stopSequence();
  if(selected==='fist' || selected==='thumb') selected='open';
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
  if(/^[1-9]$/.test(digit) && poseButtons[Number(digit)-1] && !e.repeat && !paused) {
    const chosen=poseButtons[Number(digit)-1].dataset.pose;
    if(dualPreview && e.shiftKey) otherPose=chosen;
    else selectPose(chosen);
    focusScene();
  }
  if(e.code==='Space' && !paused && !e.target.closest('button')) {
    stopSequence();
    hands[0].formation=1;
    if(selected==='fist' || selected==='thumb') selected='open';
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
  if(paused) {
    // A scripted or selected pose stays put. Disarm transient inputs so
    // opening a hand off camera during a pause cannot trigger a burst.
    if(!preview || held || space) hands[0].charge=0;
    if(!dualPreview) hands[1].charge=0;
    release();
  }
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
  const drones=[64,84.6,86.2,211].map(hz=>{
    const o=audio.createOscillator(),level=audio.createGain();
    level.gain.value=.045;
    o.frequency.value=hz;
    o.connect(level).connect(gain);
    o.start();
    return {o,level,hz};
  });
  // Each hand can sweep up and release independently. A cluster of partials
  // slightly out of tune gives the charging hum a slow metallic beat.
  const resonators=hands.map(()=> {
    const stereo=audio.createStereoPanner();
    stereo.connect(gain);
    const harmonics=[1,2,4,4.019,8].map((ratio,j)=>{
      const osc=audio.createOscillator(),env=audio.createGain();
      env.gain.value=0;
      osc.connect(env).connect(stereo);
      osc.start();
      return {osc,env,ratio,level:[.089,.074,.062,.027,.014][j]};
    });
    return {stereo,harmonics};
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
  function shatter(amount,pan){
    const band=audio.createBiquadFilter(), env=audio.createGain();
    const t=audio.currentTime;
    band.type='bandpass';
    band.frequency.setValueAtTime(4700,t);
    band.frequency.exponentialRampToValueAtTime(730,t+.48);
    band.Q.value=.82;
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(1.37*amount,t+.008);
    env.gain.exponentialRampToValueAtTime(.0001,t+1.05);
    const stereo=audio.createStereoPanner();
    stereo.pan.value=Hand.clamp(pan,-1,1);
    const hit=audio.createBufferSource();
    hit.buffer=noise;
    hit.connect(band).connect(env).connect(stereo).connect(gain);
    hit.start(t,Math.random());
    hit.stop(t+1.07);
    strike(135,.54*amount,.87,.28,pan);
    strike(1650,.10*amount,.78,.98,pan);
    const tones=[3205,2535,3245,2075,1685,2995,1605,2920,1350,4090];
    const times=[.32,.64,.94,1.24,1.48,1.61,1.72,1.78,1.97,2.12];
    for(let j=0;j<tones.length;j++){
      const x=pan+Math.sin(j*4.58)*.65;
      const hz=tones[j]*(.989+.022*Math.random());
      strike(hz,.115*amount,.63,.989,x,times[j]);
      strike(hz*1.94,.031*amount,.37,1.009,x,times[j]);
    }
  }
  let next=0, lastUpdate=-1;
  function update(){
    const t=audio.currentTime;
    if(t-lastUpdate<.016 && !hands.some(h=>h.life===0 && h.burst>0)) return;
    lastUpdate=t;
    let heat=0,impact=0,movement=0,lift=0,focus=0;
    for(let i=0;i<2;i++){
      const h=hands[i];
      heat=Math.max(heat,h.heat);
      impact=Math.max(impact,h.burst*h.life*Math.exp(1-h.life));
      movement=Math.max(movement,Math.min(1,Math.hypot(...h.drift)*3));
      lift=Math.max(lift,4*h.formation*(1-h.formation));
      focus+=h.point+h.pair+.75*h.vortex;
      const {stereo,harmonics}=resonators[i];
      const charge=Hand.smooth(h.charge/.86);
      const hz=62+183*charge;
      stereo.pan.setTargetAtTime(Hand.clamp(h.pose[9][0]*.4,-1,1),t,.06);
      for(const part of harmonics){
        part.osc.frequency.setTargetAtTime(hz*part.ratio,t,.045);
        part.env.gain.setTargetAtTime(part.level*charge,t,charge>.01?.086:.018);
      }
      if(h.life===0 && h.burst>0) shatter(Math.sqrt(h.burst),h.origin[0]*.4);
    }
    filter.frequency.setTargetAtTime(180+lift*850+movement*490+heat*610+impact*1900,t,.06);
    rush.gain.setTargetAtTime(.7+lift*.5+impact*.52,t,.065);
    const formation=Math.max(hands[0].formation,hands[1].formation);
    for(const {o,level,hz} of drones){
      o.frequency.setTargetAtTime(hz*(1+.23*heat+.016*Math.sin(t+hz)),t,.09);
      level.gain.setTargetAtTime((hz>160?.032:.053)+.024*heat+.02*formation,t,.08);
    }
    if(t>next && impact<.08 && heat<.21 && formation>0){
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
    const hz={point:1320,pair:990,pinch:659,three:831,horns:554}[name]||990;
    strike(hz,.10,.52,.985,pan);
    strike(hz*2.68,.028,.29,.96,pan);
    if(name==='pinch' || name==='three' || name==='horns') strike(hz*1.5,.076,.94,1.01,pan,.11);
  };
  return update;
}
let soundFailed=false;
function startSound(){
  if(soundFailed || (sound && audio.state==='running')) return;
  try{
    if(!audio){audio=new AudioContext();tone=soundscape()}
    sound=true;
    syncVolume();
    if(audio.state!=='running') audio.resume().catch(()=>{});
  }catch{
    soundFailed=true;
    notify('Sound is unavailable in this browser.');
  }
}
window.addEventListener('pointerdown',startSound);
window.addEventListener('pointerup',startSound);
window.addEventListener('keydown',startSound);
function paint(elapsed=0){
  renderer?.draw({hands,time,spin,metal:options.metal,
    density:options.density*quality,quality,together,elapsed,reduced:reduced.matches});
}

function advanceHand(h,i,demo,now,dt,ease,speed,holdTime){
  const data=h.tracking;
  const name=data?.name || (demo?(i?otherPose:held||space?'fist':selected):'open');
  const visible=(demo && name!=='rest') || !!data;
  const duration=visible?(demo && !playing?1.65:.54):.68;
  h.formation=reduced.matches?Number(visible):Hand.clamp(h.formation+(visible?dt:-dt)/duration);
  h.spin+=dt*options.speed*speed*(1+h.heat*1.7);
  if(demo && !i && activePose!==name){
    activePose=name;
    for(const b of poseButtons) b.setAttribute('aria-pressed',String(b.dataset.pose===name));
    if(sound && ['point','pair','pinch','three','horns'].includes(name)) tone.ping(name,h.pose[9][0]*.42);
    showState();
  }
  const closed=visible && (name==='fist' || name==='thumb');
  const target=data?.grip ?? Number(closed);
  const follow=ease(16);
  h.grip+=(target-h.grip)*follow;
  for(const pose of ['point','pair','three','pinch','horns']){
    h[pose]+=(Number(name===pose)-h[pose])*follow;
    if(h[pose]<.0001) h[pose]=0;
  }
  h.thumb+=(Number(name==='thumb' || !!data?.thumb)-h.thumb)*ease(11);
  h.life=Math.min(12,h.life+dt*3.15);
  // A relaxed palm keeps its silhouette. Only a sustained, deliberate
  // spread lets the whole hand pour into the toroidal flow.
  const wide=!!data?.spread && name==='open' && !h.missing && h.life>6.8;
  h.spreadTime=Hand.clamp(h.spreadTime+(wide?dt:-dt*2),0,1.25);
  const vortex=name==='vortex' || (h.spreadTime>(h.vortex>.02?.52:1.02) && name==='open');
  const wasVortex=h.vortex>.5;
  // A disappearing vortex falls directly to the floor, without briefly
  // reforming a hand on its way down.
  if(visible) h.vortex=Hand.clamp(h.vortex+(vortex?dt/.91:-dt/.48));
  else if(!h.formation) h.vortex=0;
  if(h.tracking && wasVortex!==(h.vortex>.5)) showState();
  h.spread+=(Number(vortex || wide)-h.spread)*follow;
  h.orbit+=(Number(closed)-h.orbit)*ease(closed?7:12);
  if(visible && (demo || !h.missing)){
    if(closed && h.grip>.65) h.charge=Math.min(1,h.charge+holdTime/fullChargeSeconds);
    if(h.charge && (demo || name==='open') && target<.28 && h.grip<.57){
      if(h.charge>=minimumCharge && options.strength>0){
        h.burst=h.charge**1.35*options.strength*(reduced.matches ? .22 : 1);
        h.origin=Hand.blend(h.pose[0],h.pose[9],.54);
        h.life=0;
      }
      h.charge=0;
    } else if(!demo && name!=='fist' && name!=='free' && name!=='open') h.charge=Math.max(0,h.charge-dt*3);
    else if(name==='free') h.charge=Math.max(0,h.charge-dt*.63);
  }
  const energy=h.charge*(.52+.48*h.charge);
  h.heat+=(energy-h.heat)*ease(energy>h.heat?13:5.5);
  const previous=h.pose;
  let goal=null;
  if(data?.rig){
    const motion=h.rig?Math.hypot(...h.rig.anchor.map((v,j)=>v-data.rig.anchor[j])):1;
    // A short, bounded look-ahead bridges display frames between camera samples.
    const lead=h.missing || reduced.matches?0:Hand.clamp((now-h.lastSeen+10)*.001,0,.04);
    const targetRig={...data.rig,anchor:data.rig.anchor.map((v,j)=>v+h.velocity[j]*lead)};
    // Follow a moving palm quickly without amplifying finger noise when
    // the tracker revises the wrist position during a turn.
    h.rig=Hand.follow(h.rig,targetRig,ease(16),ease(18+26*Hand.smooth(motion/.27)));
    goal=Hand.articulate(h.rig,h);
  } else if(data) goal=data.pose;
  else if(demo && visible) goal=Hand.demo(time,h.grip,x*1.85,y,h.point,h.pair,h);
  if(goal){
    if(demo || data?.rig || together>0){
      const anchor=Hand.blend(goal[0],goal[9],.54);
      const width=window.innerWidth||1200, height=window.innerHeight||800;
      const narrow=width<height;
      const scale=(h.rig?.size??1)*(.775-together*(narrow ? .24 : .09))*options.handSize;
      const extent=Math.max(2.56,3.41*width/height);
      const vertical=Math.max(3.41,2.56*height/width);
      const offset=demo?(i?1:-1)*(narrow?1.18:1.58)*together:anchor[0]*(1+.34*together);
      const flip=demo && i?-1:1;
      // Preview from an oblique angle. Live poses retain the measured roll.
      const roll=demo ? (.28+.37*h.point+.22*h.pair+1.05*h.thumb-.27*h.pinch)*(1-.86*together) : 0;
      const cos=Math.cos(roll),sin=Math.sin(roll);
      const center=anchor[1]-.15-(demo?.19*h.point*(1-together)+.29*h.grip:0);
      // Bound the projected fingertips as a single hand. Clamping individual
      // joints here would squash the fingers along the edge of the screen.
      let left=-Infinity,right=Infinity,bottom=-Infinity,top=Infinity;
      h.pose=goal.map(([a,b,c])=>{
        const u=(a-anchor[0])*scale,v=(b-anchor[1])*scale;
        const x=(u*cos-v*sin)*flip,y=u*sin+v*cos,z=c*scale;
        const depth=1-z/11, halfW=extent*depth-.28*scale,halfH=vertical*depth-.32*scale;
        left=Math.max(left,-halfW-x);
        right=Math.min(right,halfW-x);
        bottom=Math.max(bottom,.52-halfH-y);
        top=Math.min(top,.52+halfH-y);
        return [x,y,z];
      });
      const dx=Hand.clamp(offset,left,right),cy=Hand.clamp(center,bottom,top);
      for(const joint of h.pose){joint[0]+=dx;joint[1]+=cy}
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
  const elapsed=Math.max(0,now-last);
  // On a busy high-refresh display, present at 60/72 instead of 120/144.
  // Leave ordinary displays and demo mode alone. The elapsed time below
  // covers skipped callbacks so motion and charge timing stay unchanged.
  if(state==='live' && reserveCameraTime && elapsed<9.5) return;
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
  if(playing){
    playhead=(playhead+Math.min(.1,elapsed*.001))%24.5;
    selected=score.findLast(([start])=>start<=playhead)[1];
  }
  const both=Number(demo?dualPreview:hands.every(h=>h.tracking));
  together+=(both-together)*(reduced.matches?1:ease(9));
  if(Math.abs(together-both)<.001) together=both;
  time+=dt*speed;
  spin+=dt*options.speed*speed;
  x+=((playing?-.15+.26*Math.sin(playhead*1.16):mouseX)-x)*ease(14);
  y+=((playing?.22*Math.cos(playhead*1.8):mouseY)-y)*ease(14);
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
  $('try').hidden=$('play').hidden=true;
  $('poses').hidden=true;
  $('replay').hidden=true;
  $('status').textContent='Graphics unavailable';
  hint.hidden=true;
}
