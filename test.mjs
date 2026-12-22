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
  const buttons=get('poses').children=['open','fist','point','pair','vortex','pinch','three','horns','thumb'].map(pose=>({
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
  return {buttons,mode,track,play:()=>get('play').onclick(),pause:()=>get('pause').onclick(),focus:()=>focusCount,tick(n,dt=16.67){clock+=n*dt;advance(n,dt);return lastDraw},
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
    Hand,location:{protocol:'http:'},isSecureContext:true,performance:{now:()=>env.now},
    navigator:{mediaDevices:{getUserMedia:request}},
    document:{createElement:()=>video},
    Worker:class{
      constructor(url){env.worker=this;this.url=url}
      terminate(){this.terminated=true}
    },
    createImageBitmap:bitmap,OffscreenCanvas:class{},
    setTimeout(fn){env.timer=fn},clearTimeout(){env.timer=null},
    requestAnimationFrame(){},cancelAnimationFrame(){}
  };
  env.window=env;
  const create=runInNewContext(source('camera.js')+';createCamera',env);
  const camera=create((...args)=>events.push(args),()=>{});
  camera.start();
  return {camera,events,get worker(){return env.worker},timeout:()=>env.timer(),setTime:t=>env.now=t,
    ready:()=>env.worker.onmessage({data:{ready:true}})};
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
test('GPU warm-up can be cancelled before the camera permission prompt',()=>{
  let requests=0;
  const {camera,worker,events}=fakeCamera(()=>requests++);
  worker.onmessage({data:{warming:true}});
  assert.equal(events.at(-1)[0],'warming');
  assert.equal(requests,0);
  camera.stop();
  assert.equal(worker.terminated,true);
  worker.onmessage({data:{ready:true,delegate:'GPU'}});
  assert.equal(requests,0);
  assert.equal(events.at(-1)[0],'demo');
});

test('stalled shader preparation retries once on CPU and ignores the retired worker',async()=>{
  let requests=0;
  const fixture=fakeCamera(async()=>{
    requests++;
    return {getVideoTracks:()=>[{}],getTracks:()=>[]};
  });
  const first=fixture.worker;
  first.onmessage({data:{warming:true}});
  fixture.timeout();
  assert.equal(first.terminated,true);
  assert.equal(fixture.worker.url,'./tracking-worker.js?cpu');
  first.onmessage({data:{ready:true,delegate:'GPU'}});
  assert.equal(requests,0);
  await fixture.ready();
  assert.equal(requests,1);
  assert.equal(fixture.events.at(-1)[0],'live');
  fixture.camera.stop();
});

test('tracking falls back to CPU at setup, during warm-up or after a GPU error',async()=>{
  for(const failure of ['unavailable','setup','warm-up','frame','none']){
    const events=[],calls=[],delegates=[];
    const context={
      URL,self:{location:{href:'http://localhost/tracking-worker.js'}},
      postMessage:message=>events.push(message),
      OffscreenCanvas:class {
        getContext(kind){
          if(kind==='2d') return {fillRect(){}};
          if(failure==='unavailable') return null;
          return {getExtension(){return null}};
        }
      },
      library:{
        FilesetResolver:{async forVisionTasks(){return {}}},
        HandLandmarker:{async createFromOptions(files,{baseOptions:{delegate}}){
          delegates.push(delegate);
          if(failure==='setup' && delegate==='GPU') throw Error('Failed to initialize');
          return {
            close(){calls.push('closed')},
            detectForVideo(image,time){
              calls.push([delegate,time]);
              if(delegate==='GPU' && failure===(time?'frame':'warm-up')) throw Error('Failed to run');
              return {landmarks:[]};
            }
          };
        }}
      }
    };
    const worker=source('tracking-worker.js').replace(/import\('[^']+'\)/,'library');
    await runInNewContext(worker,context);
    assert.equal(events.at(-1).ready,true);
    const image={width:640,height:480,close(){calls.push('released')}};
    await context.self.onmessage({data:{image,time:500}});
    assert.equal(events.at(-1).delegate,failure==='none'?'GPU':'CPU');
    assert.equal(events.at(-1).aspect,4/3);
    assert.equal(events.at(-1).time,500);
    assert.deepEqual(delegates,failure==='none'?['GPU']:failure==='unavailable'?['CPU']:['GPU','CPU']);
    assert.equal(calls.filter(x=>x==='released').length,1);
    if(failure==='frame') assert.deepEqual(calls,[['GPU',0],['GPU',500],'closed',['CPU',500],'released']);
  }
});
test('video frames are deduplicated, never queued, and cancelled on stop',async()=>{
  const video={
    readyState:2, play:async()=>{},
    requestVideoFrameCallback(cb){this.tick=cb;return 42},
    cancelVideoFrameCallback(id){this.cancelled=id}
  };
  const stream={getVideoTracks:()=>[{}],getTracks:()=>[]};
  const frames=[];
  const {camera,worker,ready,setTime}=fakeCamera(async()=>stream,video,async()=>({}));
  worker.postMessage=({time})=>frames.push(time);
  await ready();
  await video.tick(100,{mediaTime:.1});
  await video.tick(130,{mediaTime:.13});
  setTime(150);
  worker.onmessage({data:{}});
  await video.tick(155,{mediaTime:.1});
  await video.tick(160,{mediaTime:.16});
  assert.deepEqual(frames,[100,160]);
  camera.stop();
  assert.equal(video.cancelled,42);
});
test('a late detector reads only the newest fresh frame, once, after completion',async()=>{
  const video={
    readyState:2, play:async()=>{},
    requestVideoFrameCallback(cb){this.tick=cb;return 1},
    cancelVideoFrameCallback(){}
  };
  const stream={getVideoTracks:()=>[{}],getTracks:()=>[]};
  let reads=0;
  const {camera,worker,ready,setTime}=fakeCamera(async()=>stream,video,async()=>({id:++reads}));
  const frames=[];
  worker.postMessage=({time,image})=>frames.push([time,image.id]);
  await ready();
  await video.tick(100,{mediaTime:.1});
  await video.tick(133,{mediaTime:.133});
  await video.tick(166,{mediaTime:.166});
  assert.equal(reads,1);
  setTime(171);
  worker.onmessage({data:{time:100}});
  await video.tick(172,{mediaTime:.166});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(frames,[[100,1],[166,2]]);
  await video.tick(200,{mediaTime:.2});
  video.readyState=1;
  setTime(201);
  worker.onmessage({data:{time:166}});
  assert.equal(reads,2);
  camera.stop();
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

test('extra gestures survive a mirrored camera, articulation and rotation',()=>{
  const mesh=Hand.createSurface();
  for(const pose of ['pinch','three','horns','spread','thumb']){
    const name={spread:'open',thumb:'fist'}[pose] || pose;
    for(let i=0;i<24;i++){
      const sign=i%2?1:-1;
      const p=Hand.demo(i,Number(pose==='thumb'),Math.sin(i)*1.6,Math.cos(i),0,0,{[pose]:1});
      const world=p.map(([x,y,z])=>({x:-x*sign*.032,y:-y*.032,z:-z*.032}));
      const image=world.map(({x,y,z})=>({x:.5+x*2,y:.5+y*3,z:z*2}));
      const data=Hand.camera(image,1.5,world,sign>0?'Right':'Left');
      for(const result of [Hand.gesture(p),data,Hand.gesture(data.pose)]){
        assert.equal(result.name,name);
        assert.equal(result.spread,pose==='spread');
        assert.equal(result.thumb,pose==='thumb');
      }
      assert.ok(mesh.update(Hand.skin(data.pose)).every(Number.isFinite));
    }
  }
});

test('a transient open prediction and changing handedness cannot release a steady fist',()=>{
  const match=runInNewContext(source('camera.js')+';createMatcher()', {Hand});
  const ui=demoUI('');
  ui.mode('live');
  function frame(i,grip,handedness){
    const landmarks=Hand.demo(0,grip,0,0).map(([x,y,z])=>({x:.5-x*.1,y:.5-y*.15,z:-z*.1}));
    const results=match([{landmarks,handedness}],1.5,40*i);
    assert.equal(results[0].side,'Right');
    ui.track(results);
    return ui.tick(2,20);
  }
  for(let i=0;i<76;i++){
    const hand=frame(i,Number(i!==55),i<30?'Right':'Left');
    assert.equal(hand.burst,0);
    if(i===75)assert.equal(hand.charge,1);
  }
  frame(76,0,'Right');
  frame(77,0,'Right');
  assert.equal(frame(78,0,'Right').burst,1);
});

test('raising an extended thumb charges the palm while pointing it sideways stays neutral',()=>{
  for(const raised of [false,true]){
    const match=runInNewContext(source('camera.js')+';createMatcher()', {Hand});
    const ui=demoUI('');
    ui.mode('live');
    const hand=Hand.demo(0,1,0,0,0,0,{thumb:1});
    const landmarks=hand.map(([x,y,z])=>({
      x:.5-(raised?-y:x)*.1,y:.5-(raised?x:y)*.15,z:-z*.1
    }));
    let result;
    for(let i=0;i<65;i++){
      ui.track(match([{landmarks,handedness:'Right'}],1.5,i*50));
      result=ui.tick(3,1000/60);
    }
    assert.equal(result.charge,Number(raised));
    assert.equal(result.tracking.thumb,raised);
  }
});

test('a thumb clears the index knuckle and cannot latch through a closed fist',()=>{
  const pose=Hand.demo(0,1,0,0,0,0,{thumb:1});
  const p=pose.map(([x,y,z])=>({x:.5+y*.1,y:.5-x*.15,z:-z*.1}));
  const image=p.map(v=>({...v}));
  let thumb=true;
  const detector={camera:()=>({name:'fist',grip:1,thumb})};
  const match=runInNewContext(source('camera.js')+';createMatcher()', {Hand:detector});
  const read=time=>match([{landmarks:image,handedness:'Right'}],1.5,time)[0];
  assert.ok(read(0).thumb);
  thumb=false;
  assert.ok(read(60).thumb);
  image[4].y=image[5].y-.01;
  const fist=read(105);
  assert.equal(fist.name,'fist');
  assert.equal(fist.thumb,false);
  image[4].y=p[4].y;
  assert.equal(read(150).thumb,false);
  thumb=true;
  assert.ok(read(195).thumb);
  thumb=false;
  for(let time=245;time<=795;time+=50) assert.ok(read(time).thumb);
  assert.equal(read(860).thumb,false);
});

test('a cropped thumbs-up keeps the tip raised and the other joints untouched',()=>{
  for(const sign of [1,-1]){
    const pose=Hand.demo(0,1,0,0,0,0,{thumb:1});
    const world=pose.map(([x,y,z])=>({x:y*.03*sign,y:-x*.03,z:-z*.03}));
    const landmarks=world.map(({x,y,z})=>({x:.5+3*x,y:.5+4.5*y,z:3*z}));
    const {rig}=Hand.camera(landmarks,1.5,world,sign===1?'Right':'Left');
    // A foreshortened thumb, with the tip going almost straight into the camera.
    rig.angles.splice(19,6,0,0,1,0,0,1);
    const original=Hand.articulate(rig);
    Hand.steadyThumb(rig,landmarks,1.5);
    const next=Hand.articulate(rig);
    assert.deepEqual(next.slice(5),original.slice(5));
    assert.ok(next[4][1]-next[2][1]>.80);
    for(let i=0;i<3;i++){
      const length=Math.hypot(...next[i+1].map((v,k)=>v-next[i+2][k]));
      assert.ok(Math.abs(length-[.67,.55,.43][i])<1e-6);
    }
  }
});

test('a fleeting second detection never shifts the field into two-hand mode',()=>{
  const ui=demoUI('');
  ui.mode('live');
  const sample=time=>({pose:Hand.demo(0,0,0,0),name:'open',grip:0,time});
  let frame;
  for(let time=0;time<=360;time+=40){
    ui.track([sample(time),time===40 || time>=120?sample(time):null]);
    frame=ui.tick(2,20);
    if(time<200) assert.equal(frame.hands[1].formation,0);
  }
  assert.ok(frame.hands[1].formation>.25 && frame.together>.65);
});

test('a previously confirmed spread tolerates brief fingertip loss at the image edge',()=>{
  const match=runInNewContext(source('camera.js')+';createMatcher()', {Hand});
  const open=Hand.demo(0,0,0,0,0,0,{spread:1});
  const landmarks=open.map(([x,y,z])=>({x:.5-x*.13,y:.45-y*.195,z:-z*.13}));
  const frame=(time,pose)=>match([{landmarks,world:pose.map(([x,y,z])=>({x:-x,y:-y,z:-z})),handedness:'Right'}],1.5,time)[0];
  const curled=Hand.demo(0,0,0,0,0,0,{horns:1});
  assert.equal(frame(0,curled).spread,false);
  assert.equal(frame(40,open).spread,true);
  assert.equal(frame(80,open).name,'open');
  for(let t=140;t<=540;t+=100) assert.equal(frame(t,curled).spread,true);
  assert.equal(frame(580,curled).spread,false);
  assert.equal(frame(620,curled).name,'open');
  assert.equal(frame(700,curled).name,'horns');
});

test('a sustained wide spread forms a vortex and relaxing restores the hand',()=>{
  const ui=demoUI('');
  ui.mode('live');
  function hold(spread,n){
    const pose=Hand.demo(0,0,0,0,0,0,{spread:Number(spread)});
    let result;
    for(let i=0;i<n;i++){
      ui.track([{pose,...Hand.gesture(pose)},null]);
      result=ui.tick(3,1000/60);
    }
    return result;
  }
  assert.equal(hold(false,45).vortex,0);
  assert.equal(hold(true,18).vortex,0);
  assert.equal(hold(true,24).vortex,1);
  assert.equal(hold(false,22).vortex,0);
  assert.equal(hold(false,1).burst,0);
});

test('pausing a full charge keeps the scripted release and disarms a held key',()=>{
  const ui=demoUI('');
  ui.play();
  assert.equal(ui.tick(207,1000/30).charge,1);
  ui.pause();
  ui.tick(120,1000/30);
  ui.pause();
  const released=ui.tick(9,1000/30);
  assert.equal(released.burst,1);
  assert.ok(released.life<1);
  const held=demoUI();
  held.key('Space');
  assert.equal(held.tick(170).charge,1);
  held.pause();
  held.key('Space',undefined,'keyup');
  held.pause();
  assert.equal(held.tick(20).burst,0);
});

test('the automatic performance has two charges, a vortex and a landing, and can be interrupted',()=>{
  const ui=demoUI('');
  ui.play();
  const bursts=[];
  let hand;
  for(let i=1;i<=720;i++){
    hand=ui.tick(1,1000/30);
    if(hand.life===0) bursts.push([i/30,hand.burst]);
    if(i===330) assert.ok(hand.thumb>.99);
    if(i===600) assert.equal(hand.vortex,1);
  }
  assert.equal(hand.formation,0);
  assert.equal(bursts.length,2);
  bursts.forEach(([time,power],i)=>{
    assert.ok(Math.abs(time-[7.06,12.30][i])<.13);
    assert.equal(power,1);
  });
  for(const [key,shape] of [['6','pinch'],['7','three'],['8','horns'],['5','vortex']]){
    ui.key(key);
    assert.ok(ui.tick(66)[shape]>.99);
  }
});
