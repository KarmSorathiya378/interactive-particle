import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const Hand=runInNewContext(source('hand.js')+';Hand');

test('thumb and finger segments hold their lengths throughout each curl',()=>{
  function lengths(pose){
    const values=[];
    for(const root of [1,5,9,13,17]) for(let i=root;i<root+3;i++){
      values.push(Math.hypot(...pose[i].map((v,j)=>v-pose[i+1][j])));
    }
    return values;
  }
  const open=lengths(Hand.demo(0,0,0,0));
  for(let step=0;step<=40;step++){
    const s=step/40;
    for(const [g,p,t] of [[s,0,0],[0,s,0],[0,0,s],[1-s,0,s]]){
      const pose=Hand.demo(step,g,Math.sin(step),Math.cos(step),p,t);
      lengths(pose).forEach((v,i)=>assert.ok(Math.abs(v-open[i])<1e-6));
    }
  }
});

test('silver skin is connected, consistently wound and open only at the wrist',()=>{
  const {indices,vertices,update}=Hand.createSurface();
  update(Hand.skin(Hand.demo(0,0,0,0)));
  const count=vertices.length/7,edges=new Set();
  const graph=Array.from({length:count},()=>[]);
  for(let i=0;i<indices.length;i+=3){
    for(let j=0;j<3;j++){
      const a=indices[i+j],b=indices[i+(j+1)%3];
      assert.ok(a<count && b<count && a!==b);
      assert.ok(!edges.has(a*count+b),'duplicate directed edge');
      edges.add(a*count+b);
      graph[a].push(b);
    }
  }
  const reached=new Set([0]);
  for(const a of reached) for(const b of graph[a]) reached.add(b);
  assert.equal(reached.size,count);
  let boundary=0;
  for(const edge of edges){
    const a=Math.floor(edge/count),b=edge%count;
    if(!edges.has(b*count+a)){
      assert.equal(vertices[7*a+3],0);
      assert.equal(vertices[7*b+3],0);
      boundary++;
    }
  }
  assert.equal(boundary,40);
  assert.equal(count-(edges.size+boundary)/2+indices.length/3,1);
});

test('the welded mesh reuses its buffers and has finite normals through all gestures',()=>{
  const mesh=Hand.createSurface();
  for(let i=0;i<=12;i++){
    const grip=i/12;
    for(const [point,pair] of [[0,0],[1-grip,0],[0,1-grip]]){
      const pose=Hand.demo(i,grip,Math.sin(i),Math.cos(i),point,pair);
      const v=mesh.update(Hand.skin(pose));
      assert.equal(v,mesh.vertices);
      assert.ok(v.every(Number.isFinite));
      for(let j=4;j<v.length;j+=7)
        assert.ok(Math.hypot(v[j],v[j+1],v[j+2])>1e-8,'surface normal collapsed');
    }
  }
});

// Exercise the actual input handlers without graphics or a media device.
function demoUI(hash='#demo'){
  const element=()=>({style:{},children:[],childNodes:[],setAttribute(){},append(){},before(){},
    classList:{toggle(){}},replaceChildren(){},querySelector(){return {}},addEventListener(){},
    closest(){return null},lastElementChild:{},firstElementChild:{}});
  const ids=new Map(),handlers={};
  const get=id=>{if(!ids.has(id))ids.set(id,element());return ids.get(id)};
  const buttons=get('poses').children=['open','fist','point','pair'].map(pose=>({
    ...element(),dataset:{pose},closest:selector=>['button','#poses'].includes(selector)
  }));
  let lastDraw,focusCount=0,clock=0,mode,track;
  get('panel').hidden=true;
  const canvas=get('scene');
  canvas.focus=()=>focusCount++;
  const env={Hand,matchMedia:()=>({matches:false}),document:{
    getElementById:get,createElementNS:element,createElement:element,querySelector:get,
    querySelectorAll:()=>['strength','speed','density','metal'].map(id=>({id,valueAsNumber:100,previousElementSibling:{}})),
    addEventListener:(name,fn)=>{handlers[name]=fn}
  },window:{location:{hash},addEventListener(){}},Particles:{create:()=>({draw(opts){lastDraw={...opts,...opts.hands[0],hands:opts.hands.map(h=>({...h}))};return [[50,50],[50,50]]}})},
    performance:{now:()=>clock},createCamera:(m,t)=>{mode=m;track=t;return {}},requestAnimationFrame(){}};
  const advance=runInNewContext(source('app.js')+';((n,dt)=>{while(n--)animate(last+dt)})',env);
  return {buttons,mode,track,pause:()=>get('pause').onclick(),focus:()=>focusCount,tick(n,dt=16.67){clock+=n*dt;advance(n,dt);return lastDraw},
    key(code,target=canvas,type='keydown'){
      let captured=false;
      handlers[type]({target,code,key:code,preventDefault(){captured=true}});
      return captured;
    }};
}
test('pointer pose selection returns Space to the scene, keyboard activation stays native',()=>{
  const ui=demoUI();
  ui.buttons[2].onclick({detail:0});
  assert.equal(ui.focus(),0);
  assert.equal(ui.key('Space',ui.buttons[2]),false);
  assert.ok(ui.tick(20).point>.99);
  ui.key('Escape',ui.buttons[2]);
  assert.equal(ui.focus(),1);
  ui.buttons[3].onclick({detail:1});
  assert.equal(ui.focus(),2);
  const initial=ui.tick(20);
  assert.ok(initial.pair>.99 && initial.burst===0);
  assert.equal(ui.key('Space'),true);
  assert.ok(ui.tick(20).heat<.1);
  assert.ok(ui.tick(155).heat>.97);
  ui.key('Space',undefined,'keyup');
  const release=ui.tick(9);
  assert.ok(release.burst>.97 && release.life<.6);
  assert.ok(ui.tick(20).pair>.99);
});
test('formation can be replayed, interrupted and paused, with quality recovery',()=>{
  const ui=demoUI();
  const start=ui.tick(1).formation;
  assert.ok(start<.1);
  ui.pause();
  assert.equal(ui.tick(35).formation,start);
  ui.pause();
  assert.equal(ui.tick(110).formation,1);
  ui.key('KeyR');
  assert.ok(ui.tick(1).formation<.1);
  ui.key('1');
  assert.equal(ui.tick(1).formation,1);
  assert.ok(ui.tick(160,34).quality<.51);
  assert.equal(ui.tick(480,16).quality,1);
});

test('surface is finite through articulation, rotation and wrist fade',()=>{
  for(let step=0;step<=16;step++){
    const pose=Hand.demo(step*.4,step/16,Math.sin(step),Math.cos(step));
    assert.equal(pose.length,21);
    const surface=Hand.skin(pose);
    assert.equal(surface.length,64*48*6*4);
    assert.ok(surface.every(Number.isFinite));
    assert.equal(surface[3],0);
    assert.equal(surface.at(-1),1);
  }
});
test('closure separates an open hand, a single bent finger and a fist',()=>{
  for(const x of [-1,0,1]){
    const open=Hand.demo(0,0,x,.5);
    const closed=Hand.demo(0,1,x,.5);
    assert.ok(Hand.closure(open)<.1);
    assert.ok(Hand.closure(closed)>.85);
    open.splice(5,4,...closed.slice(5,9));
    assert.ok(Hand.closure(open)<.45);
  }
});
test('camera mirrors motion, preserves depth and responds to individual tips',()=>{
  const pts=Hand.demo(0,0,0,0).map(([x,y,z])=>({x:.5-x*.1,y:.5-y*.15,z:-z*.1}));
  const before=Hand.camera(pts,1.5);
  pts[8].x+=.1;
  pts[8].z-=.1;
  const after=Hand.camera(pts,1.5);
  assert.ok(after.pose[8][0]<before.pose[8][0]);
  assert.ok(after.pose[8][2]>before.pose[8][2]);
  assert.deepEqual(after.pose[12],before.pose[12]);
});

test('demo and mirrored tracking agree across rotations and finger combinations',()=>{
  for(const [name,g,p,t] of [['open',0,0,0],['fist',1,0,0],['point',0,1,0],['pair',0,0,1]]){
    for(let i=0;i<12;i++){
      const pose=Hand.demo(i,g,Math.sin(i),Math.cos(i),p,t);
      const world=pose.map(([x,y,z])=>({x:-x,y:-y,z:-z}));
      const image=world.map(({x,y,z})=>({x:.5+x*.1,y:.5+y*.15,z:z*.1}));
      for(const data of [Hand.gesture(pose),Hand.camera(image,1.5),Hand.camera(image,1.5,world)]) {
        assert.equal(data.name,name);
        assert.ok(g ? data.grip>.9 : data.grip<.1);
      }
    }
  }
});
test('a finger reaching toward the camera keeps its thickness',()=>{
  const pose=Hand.demo(0,0,0,0);
  const [x,y,z]=pose[5];
  for(let i=1;i<=3;i++) pose[5+i]=[x,y,z+i*.5];
  const skin=Hand.skin(pose);
  const row=(2*Hand.rows+4)*Hand.cols*4;
  const opposite=row+Hand.cols*2;
  assert.ok(Math.hypot(skin[row]-skin[opposite],skin[row+1]-skin[opposite+1])>.3);
});

function fakeCamera(request,video={play:async()=>{}},bitmap=()=>{}) {
  const events=[];
  const env={
    Hand,location:{protocol:'http:'},isSecureContext:true,
    navigator:{mediaDevices:{getUserMedia:request}},
    document:{createElement:()=>video},
    Worker:class{
      constructor(){env.worker=this}
      terminate(){this.terminated=true}
    },
    createImageBitmap:bitmap,OffscreenCanvas:class{},setTimeout(){},clearTimeout(){},
    requestAnimationFrame(){},cancelAnimationFrame(){}
  };
  env.window=env;
  const create=runInNewContext(source('camera.js')+';createCamera',env);
  const camera=create((...args)=>events.push(args),()=>{});
  camera.start();
  return {camera,events,worker:env.worker,ready:()=>env.worker.onmessage({data:{ready:true}})};
}
test('missing model never opens a camera',()=>{
  let requested=false;
  const {camera,worker,events}=fakeCamera(()=>{requested=true});
  worker.onmessage({data:{error:'missing model'}});
  assert.equal(requested,false);
  assert.equal(worker.terminated,true);
  assert.equal(camera.active,false);
  assert.deepEqual(events.at(-1),['demo','missing model']);
});
test('video frames are deduplicated, never queued, and cancelled on stop',async()=>{
  const video={
    readyState:2, play:async()=>{},
    requestVideoFrameCallback(cb){this.tick=cb;return 42},
    cancelVideoFrameCallback(id){this.cancelled=id}
  };
  const stream={getVideoTracks:()=>[{}],getTracks:()=>[]};
  const frames=[];
  const {camera,worker,ready}=fakeCamera(async()=>stream,video,async()=>({}));
  worker.postMessage=({time})=>frames.push(time);
  await ready();
  await video.tick(100,{mediaTime:.1});
  await video.tick(130,{mediaTime:.13});
  worker.onmessage({data:{}});
  await video.tick(135,{mediaTime:.1});
  await video.tick(160,{mediaTime:.16});
  assert.deepEqual(frames,[100,160]);
  camera.stop();
  assert.equal(video.cancelled,42);
});
test('denied permission presents recovery and returns to demo',async()=>{
  const {events,ready}=fakeCamera(async constraints=>{
    assert.equal(constraints.audio,false);
    throw new DOMException('Denied','NotAllowedError');
  });
  await ready();
  assert.deepEqual(events.map(e=>e[0]),['loading','permission','demo']);
  assert.match(events.at(-1)[1],/denied/);
});
test('stop closes live tracks and late permission grants',async()=>{
  for(const cancel of [true,false]){
    let stopped=0;
    const track={stop(){stopped++}};
    const {camera,worker,events,ready}=fakeCamera(async()=>({
      getTracks:()=>[track],getVideoTracks:()=>[track]
    }));
    const pending=ready();
    if(cancel) camera.stop();
    await pending;
    if(!cancel){
      assert.equal(events.at(-1)[0],'live');
      camera.stop();
    }
    assert.equal(worker.terminated,true);
    assert.equal(stopped,1);
    assert.equal(events.at(-1)[0],'demo');
  }
});


test('camera waits for landmarks, tolerates short gaps and dissolves without releasing a fist',()=>{
  const ui=demoUI('');
  const fist={pose:Hand.demo(0,1,0,0),grip:1,name:'fist'};
  const open={pose:Hand.demo(0,0,0,0),grip:0,name:'open'};
  ui.key('Space');
  for(const state of ['demo','loading','permission','live']){
    ui.mode(state);
    assert.equal(ui.tick(90).formation,0);
  }
  ui.track([fist,null]);
  const rise=ui.tick(15);
  assert.ok(rise.formation>0 && rise.formation<1);
  ui.track([fist,null]);
  assert.ok(ui.tick(32).heat<.2);
  for(let i=0;i<4;i++){ui.track([fist,null]);ui.tick(35)}
  assert.ok(ui.tick(1).heat>.95);
  ui.track([fist,null]);
  ui.tick(4);
  ui.track(null);
  assert.equal(ui.tick(3).formation,1);
  const loss=ui.tick(17);
  assert.ok(loss.formation>0 && loss.formation<1);
  assert.equal(loss.pose,fist.pose);
  assert.equal(ui.tick(45).formation,0);
  ui.track([open,null]);
  assert.equal(ui.tick(40).burst,0);
  for(let i=0;i<4;i++){ui.track([fist,null]);ui.tick(42)}
  ui.track([open,null]);
  assert.ok(ui.tick(8).burst>.95);
  ui.mode('demo');
  assert.equal(ui.tick(60).formation,0);
});

test('both hands retain depth, joint lengths and curl direction through profile and back views',()=>{
  const mesh=Hand.createSurface();
  const lengths=p=>[1,5,9,13,17].flatMap(base=>[0,1,2].map(k=>
    Math.hypot(...p[base+k].map((v,i)=>v-p[base+k+1][i]))));
  const rest=lengths(Hand.demo(0,0,0,0));
  for(const sign of [1,-1]) for(const [name,g,p,t] of [['open',0,0,0],['fist',1,0,0],['point',0,1,0],['pair',0,0,1]]){
    let previous;
    for(const angle of [-180,-110,-90,-87,-50,0,50,87,90,110,180]){
      const a=angle*Math.PI/180;
      const pose=Hand.demo(.5,g,0,0,p,t);
      const world=pose.map(([x,y,z])=>({x:-sign*(x*Math.cos(a)+z*Math.sin(a))*.04,
        y:-y*.04,z:(x*Math.sin(a)-z*Math.cos(a))*.04}));
      // Deliberately flatten screen depth. The metric frame should survive.
      const image=world.map(({x,y})=>({x:.5+x*2.1,y:.5+y*3.15,z:0}));
      const data=Hand.camera(image,1.5,world,sign===1?'Right':'Left');
      assert.equal(data.name,name);
      assert.equal(data.rig.sign,sign);
      assert.equal(Hand.gesture(data.pose).name,name);
      if(g) for(const i of [1,5,9,13]) assert.ok(data.rig.angles[i]>1);
      previous=Hand.follow(previous,data.rig,.53);
      const fitted=Hand.articulate(previous);
      lengths(fitted).forEach((l,i)=>assert.ok(Math.abs(l-rest[i])<1e-6));
      assert.ok(mesh.update(Hand.skin(fitted)).every(Number.isFinite));
    }
  }
});

test('heavy fragments respond to release, stay above the floor and settle',()=>{
  const particles=runInNewContext(source('particles.js')+';Particles',{Hand});
  const rubble=particles.rubble(80,()=>.5);
  const step=(t,life,burst)=>rubble(t,t,[0,1].map(i=>({
    center:[0,0,0],origin:[0,0,0],pose:Hand.demo(0,0,0,0),formation:0,heat:0,point:0,life,burst:i?0:burst
  })));
  step(.05,12,0);
  let top=-2;
  for(let i=0;i<240;i++){
    const data=step(.06+i/60,i/20,1);
    assert.ok(data.every(Number.isFinite));
    for(let j=1;j<data.length;j+=8){
      assert.ok(data[j]>=-1.82);
      top=Math.max(data[j],top);
      if(i===239) assert.ok(data[j]<-1.66);
    }
  }
  assert.ok(top>-1.3);
});


test('two hands keep their slots through reordered detections, crossing and a dropout',()=>{
  const match=runInNewContext(source('camera.js')+';createMatcher()', {Hand});
  function sample(x,handedness){
    const landmarks=Hand.demo(.1,0,0,0).map(([a,b,c])=>({x:x+a*.06,y:.5-b*.1,z:-c*.06}));
    return {landmarks,handedness};
  }
  const left=x=>sample(x,'Left'), right=x=>sample(x,'Right');
  for(let i=0;i<9;i++){
    const frame=[left(.18+i*.08),right(.82-i*.08)];
    const result=match(i%2?frame.reverse():frame,1.5,40*i);
    assert.equal(result[0].side,'Left');
    assert.equal(result[1].side,'Right');
    if(i!==4) assert.equal(result[0].pose[0][0]>result[1].pose[0][0],i<4);
  }
  const one=match([right(.14)],1.5,360);
  assert.equal(one[0],null);
  assert.equal(one[1].side,'Right');
  const both=match([right(.16),left(.79)],1.5,400);
  assert.equal(both[0].fresh,false);
  assert.equal(both[1].fresh,false);
  const uncertain=match([right(.78),right(.15)],1.5,440);
  assert.equal(uncertain[0].side,'Left');
  assert.equal(uncertain[1].side,'Right');
});

test('charging and releasing one hand leaves the other armed until it disappears',()=>{
  const ui=demoUI('');
  ui.mode('live');
  const sample=(name,x)=>({pose:Hand.demo(0,+(name==='fist'),x,0),grip:+(name==='fist'),name});
  const left=sample('fist',-1),right=sample('fist',1);
  for(let i=0;i<4;i++){ui.track([left,right]);ui.tick(42)}
  let result=ui.tick(1);
  assert.ok(result.hands.every(h=>h.charge>.98 && h.formation===1));
  ui.track([sample('open',-1),right]);
  result=ui.tick(9);
  const [a,b]=result.hands;
  assert.ok(a.burst>.98 && a.charge===0 && a.origin[0]<0);
  assert.ok(b.charge===1 && b.burst===0);
  ui.track([sample('point',-.35),null]);
  result=ui.tick(50);
  assert.deepEqual(result.hands[0].origin,a.origin);
  assert.equal(result.hands[1].formation,0);
  assert.equal(result.hands[1].burst,0);
  assert.ok(result.hands[0].point>.95 && result.hands[0].formation===1);
  ui.track([null,sample('open',1)]);
  result=ui.tick(46);
  assert.equal(result.hands[1].burst,0);
  assert.equal(result.hands[1].formation,1);
});

test('two independent bursts retain different origins and do not repeat',()=>{
  const ui=demoUI('');
  ui.mode('live');
  for(const closed of [1,0]){
    const frame=[-1,1].map(x=>({pose:Hand.demo(0,closed,x,0),name:closed?'fist':'open',grip:closed}));
    if(closed) for(let i=0;i<4;i++){ui.track(frame);ui.tick(42)}
    ui.track(frame);
    const result=ui.tick(8);
    if(!closed){
      const [a,b]=result.hands;
      assert.ok(a.burst>.95 && b.burst>.95);
      assert.ok(a.origin[0]<0 && b.origin[0]>0);
      const after=ui.tick(18);
      assert.ok(after.hands.every(h=>h.life>1 && h.charge===0));
    }
  }
});

test('tap, partial and full charge resolve independently of display refresh',()=>{
  for(const hz of [30,60,120]){
    const ui=demoUI();
    const tick=seconds=>ui.tick(Math.round(seconds*hz),1000/hz);
    ui.key('Space');
    tick(.2);
    ui.key('Space',undefined,'keyup');
    assert.equal(tick(.3).burst,0);
    ui.key('Space');
    const partial=tick(1.3);
    assert.ok(partial.charge>.46 && partial.charge<.54 && partial.orbit>.99);
    ui.key('Space',undefined,'keyup');
    const released=tick(.3);
    assert.ok(released.burst>.33 && released.burst<.46 && released.orbit<.05);
    ui.key('Space');
    assert.equal(tick(2.7).charge,1);
    ui.key('Space',undefined,'keyup');
    assert.equal(tick(.2).burst,1);
  }
});

test('slow successive frames retain identity, an empty frame cancels the grace period',()=>{
  const match=runInNewContext(source('camera.js')+';createMatcher()', {Hand});
  const landmarks=Hand.demo(0,0,0,0).map(([x,y,z])=>({x:.5-x*.1,y:.5-y*.15,z:-z*.1}));
  const frame=[{landmarks,handedness:'Left'}];
  assert.equal(match(frame,1.5,0)[0].fresh,true);
  assert.equal(match(frame,1.5,830)[0].fresh,false);
  match([],1.5,920);
  assert.equal(match(frame,1.5,1660)[0].fresh,true);
});
