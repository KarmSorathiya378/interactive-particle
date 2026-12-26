'use strict';
// Right-handed scene. +Y points up, +Z points toward the viewer.
// The pose array follows the 21 MediaPipe hand landmark indices.
const Hand = (() => {
  const {sin, cos, hypot, exp, PI} = Math;
  const add = (p,q,t=1) => [p[0]+t*q[0], p[1]+t*q[1], p[2]+t*q[2]];
  const diff = (p,q) => add(p,q,-1);
  const len = p => hypot(...p);
  const unit = p => {
    const length=len(p)||1;
    return p.map(v=>v/length);
  };
  const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a];
  const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
  const mix = (x,y,t) => x+(y-x)*t;
  const blend = (p,q,t) => p.map((x,i)=>mix(x,q[i],t));
  const smooth = t => clamp(t)**2*(3-2*clamp(t));
  const bell = x => exp(-x*x);

  // Each long finger is a three-link chain with a different spread and curl.
  function demo(time, grip, mx, my, point=0, pair=0,shape={}) {
    const {pinch=0,three=0,horns=0,thumb:raised=0,spread=0}=shape;
    const fold=clamp(grip+point+pair+horns+three);
    const p = [[0,-1,0],[-.38,-.46+.14*fold,.115+.17*fold]];
    // The thumb rotates out of the palm before crossing the folded fingers.
    // Interpolate directions so opposition never shortens a bone.
    const oppose=smooth((fold-.12)/.86)*(1-raised);
    const touch=[[-.68,.52,.49],[-.24,.79,.57],[.34,.75,.56]];
    const thumb=[
      [[-.49,.35,.14],[-.30,.55,.45],.67],
      [[-.39,.34,.12],[.13,.42,.45],.55],
      [[-.26,.35,.06],[.39,.17,.054],.43]
    ];
    thumb.forEach(([open,closed,length],j)=>{
      let dir=blend(open,closed,smooth((oppose-j*.065)/(1-j*.065)));
      // With two fingers up, the thumb rests on the ring finger.
      dir[0]+=(pair+three)*(j===0?.29:.13)-.44*raised;
      dir[1]-=(pair+three)*(j===0?.16:.07)+.34*spread+.26*raised;
      dir[2]+=.25*sin(PI*oppose);
      dir=blend(dir,touch[j],pinch);
      p.push(add(p[j+1],unit(dir),length));
    });
    const fingers = [
      [-.62,.87,.04,-.206,.81,.50,.35],
      [-.20,.97,-.04,-.025,.91,.56,.39],
      [.23,.89,-.02,.143,.83,.54,.36],
      [.62,.67,.09,.35,.64,.39,.30]
    ];
    fingers.forEach(([x,y,z,splay,a,b,c],i)=>{
      const curl=grip+(i>0?point:0)+(i>1?pair:0)+(i===3?three:0)+(i===1||i===2?horns:0);
      // The ulnar side cups inward, with the little finger leading the curl.
      const g = clamp((curl-.04*(3-i))/.88);
      const cup=fold*(i===3?1:i===2?.42:0);
      const side = (splay*(1+spread*.68)+.023*sin(time*1.23+i)+pair*(i===1?.21:-.067)+point*.096
        +horns*(i===0?-.18:.12)+three*(i-1)*.12)*(1-smooth(g));
      let q = [x-.045*cup,y-.055*cup,z+.16*cup];
      p.push(q);
      let bend=.045+.048*i+.045*sin(time*1.45+i*.9);
      [a,b,c].forEach((l,j)=>{
        const flex=smooth(j===0?g:j===1?g*1.16:(g-.14)/.86);
        const angle=[1.44+.025*i,1.77-.022*i,1.08][j];
        const bendStep=mix(j===0?bend:j===1?.12:.065,angle,flex);
        bend=(j===0?0:bend)+mix(bendStep,[.68,1.49,1.02][j],i===0?pinch:0);
        const inward=(1.1-i)*.051*smooth(g);
        q = add(q,unit([sin(side)*cos(bend)+inward*sin(bend),cos(side)*cos(bend),sin(bend)]),l);
        p.push(q);
      });
    });
    const turn = -.18+.17*sin(time*.68)+mx*.66-.12*fold-3.03*raised;
    const tilt = .14+.066*sin(time*.74)+mx*.12;
    const pitch = -.09+.055*sin(time*.9)-my*.38+.14*grip;
    return p.map(([x,y,z])=>{
      const v = y*cos(pitch)-z*sin(pitch), w = y*sin(pitch)+z*cos(pitch);
      const u = x*cos(turn)+w*sin(turn);
      return [u*cos(tilt)+v*sin(tilt)+.11+mx*.54+.055*sin(time*.81),
              v*cos(tilt)-u*sin(tilt)+.05*sin(time*.93)+my*.26+grip*.45,
              w*cos(turn)-x*sin(turn)];
    });
  }

  function gesture(points,screen,previous) {
    const distance=(a,b)=>len(diff(points[a],points[b]));
    const span=Math.max(1e-6,.5*(distance(0,9)+1.35*distance(5,17)));
    const forward=unit(diff(points[9],points[0]));
    const plane=screen?.map(([x,y])=>[x,y,0]);
    const imageSpan=plane?.length ? .5*(len(diff(plane[0],plane[9]))+1.35*len(diff(plane[5],plane[17]))) : 0;
    const axis=imageSpan>1e-5?unit(diff(plane[9],plane[0])):null;
    const imageGap=axis?len(diff(plane[4],plane[8]))/imageSpan:Infinity;
    const curls=[5,9,13,17].map(base=>{
      const root=points[base], tip=points[base+3], wrist=points[0];
      const length=len(diff(root,wrist)) || 1;
      // A finger can be straight but folded at the knuckle. Check both
      // its reach from the wrist and its direction relative to the palm.
      const chord=diff(tip,root);
      let arc=0;
      for(let j=base;j<base+3;j++) arc+=len(diff(points[j+1],points[j]));
      const reach=(len(diff(tip,wrist))-length)/length;
      const advance=dot(chord,forward)/(arc||1);
      let extension=.43*smooth((reach-.14)/.46)+.47*smooth((advance-.10)/.56)
        +.10*smooth((len(chord)/(arc||1)-.55)/.4);
      // A visible fingertip folding back over the palm breaks a tie in
      // depth. Near a profile view the world measurement takes precedence.
      if(axis && advance<.63){
        const travel=dot(diff(plane[base+3],plane[base]),axis)/imageSpan;
        extension*=1-.78*smooth((.02-travel)/.21)*smooth((.63-advance)/.23);
      }
      return 1-extension;
    });
    // One straight finger vetoes a fist even if the other three are fully folded.
    const [index,middle,ring,pinky]=curls;
    // Distances are in palm lengths, independent of camera distance and roll.
    const gap=distance(4,8)/span;
    const grip=smooth((Math.min(...curls)-.2)/.58);
    const pinch=previous==='pinch';
    // Depth at two touching fingertips is often ambiguous. Image contact
    // counts only with a bent index and at least two other fingers raised.
    const contact=index>.22 && (gap<(pinch?.37:.29) || imageGap<(pinch?.38:.30));
    let name='free';
    if(grip>.66) name='fist';
    else if(contact && [middle,ring,pinky].filter(c=>c<.48).length>=2) name='pinch';
    else if(Math.max(...curls)<.44) name='open';
    else if(index<.4 && pinky<.46 && Math.min(middle,ring)>.55) name='horns';
    else if(Math.max(index,middle,ring)<.45 && pinky>.53) name='three';
    else if(index<.42 && Math.min(ring,pinky)>.53) {
      if(middle>.54) name='point';
      if(middle<.43) name='pair';
    }
    const thumb=name==='fist' && gap>.65 && distance(2,4)>.94*(distance(2,3)+distance(3,4));
    // Distinguish a deliberate fan from fingers held together. A visible
    // gap between the outer fingers and an extended thumb give independent
    // evidence when the estimated depth compresses one of the spans.
    const fan=distance(8,20)/span,thumbOut=distance(4,5)/span;
    const visibleFan=axis && len(diff(plane[8],plane[20]))>1.12*imageSpan &&
      len(diff(plane[4],plane[5]))>.63*imageSpan && imageGap>.90;
    const spread=name==='open' && (fan>1.36 || (gap>.86 && thumbOut>.9) ||
      (visibleFan && fan>.89 && thumbOut>.58));
    return {grip,name,thumb,spread};
  }
  const closure=points=>gesture(points).grip;

  const dot=(v,w)=>v[0]*w[0]+v[1]*w[1]+v[2]*w[2];
  const fingers=[
    [-.63,.87,.04,.81,.50,.35],[-.20,.97,-.04,.91,.56,.39],
    [.23,.89,-.02,.83,.54,.36],[.63,.67,.09,.64,.39,.30]
  ];
  const thumbLengths=[.67,.55,.43];
  const indexLengths=fingers[0].slice(3);

  // Image landmarks describe the visible silhouette. World landmarks also
  // tell us how far each finger points into or out of the screen. Register
  // the two using palm distances only, so bending one finger never moves
  // the others. Ignore very short spans (a hand seen in profile).
  function register(metric,raw){
    const ratios=[];
    for(const [a,b] of [[0,5],[0,9],[0,13],[0,17],[5,17]]){
      const m=diff(metric[b],metric[a]), s=diff(raw[b],raw[a]);
      const d=Math.hypot(s[0],s[1]), w=Math.hypot(m[0],m[1]);
      if(d>1e-6 && w>len(m)*.34) ratios.push(w/d);
    }
    if(!ratios.length) return metric;
    ratios.sort((a,b)=>a-b);
    const scale=ratios[ratios.length>>1];
    // A tightly closed fist can be estimated as pointing straight at the
    // camera. Only borrow image depth when the wrist measurements agree on
    // direction but the projected palm is much longer than the 3D estimate.
    const m=diff(metric[9],metric[0]),s=diff(raw[9],raw[0]);
    const visible=v=>Math.hypot(v[0],v[1])/len(v);
    const correction=s[2]*m[2]>0?.75*smooth((visible(s)-visible(m)-.11)/.56):0;
    return metric.map(([x,y,z],i)=>{
      const v=diff(raw[i],raw[0]);
      return [mix(x,metric[0][0]+v[0]*scale,.72),mix(y,metric[0][1]+v[1]*scale,.72),
        mix(z,metric[0][2]+v[2]*scale,correction)];
    });
  }

  // Store each segment's own elevation and sideways angle in a palm-local
  // frame. A folded ring finger must stay folded during a V sign, even when
  // the detector changes its estimate of which side of the palm we see.
  function measure(p,anchor,sign,{thumb,name}){
    const up=unit(diff(blend(p[9],p[13],.46),p[0]));
    const side=diff(p[17],p[5]);
    const normal=unit(cross(side,up));
    if(len(normal)<.9 || len(side)<1e-6) return null;
    const right=cross(up,normal);
    const front=normal.map(x=>x*sign);
    const local=v=>[dot(v,right),dot(v,up),dot(v,front)];
    const angles=[],lateral=[],roots=[];
    const scale=1.93/len(diff(blend(p[9],p[13],.46),p[0]));
    for(let i=0;i<4;i++){
      const root=5+i*4;
      const measured=local(diff(p[root],p[0])).map((v,k)=>v*scale-(k===1?1:0));
      for(let k=0;k<3;k++){
        const rest=fingers[i][k],limit=k===0?.095:.15;
        roots.push(rest+clamp((measured[k]-rest)*.74,-limit,limit));
      }
      for(let j=0;j<3;j++){
        const v=unit(local(diff(p[root+j+1],p[root+j])));
        const side=Math.atan2(v[0],Math.hypot(v[1],v[2]));
        if(j===0) angles.push(side);
        else lateral.push(side);
        angles.push(Math.atan2(v[2],v[1]));
      }
    }
    // The thumb base slides around the palm when opposing the fingers.
    roots.push(...local(diff(p[1],p[0])).map((v,k)=>v*scale-(k===1?1:0)));
    for(let i=1;i<=3;i++) angles.push(...unit(local(diff(p[i+1],p[i]))));
    return {anchor,up,right,sign,angles,lateral,roots,thumb:Number(thumb),pinch:Number(name==='pinch')};
  }

  // Interpolate the frame and local joint parameters, then rebuild the links.
  // Blending fingertips independently would cut across the palm on fast turns.
  function follow(old,next,t,position=t){
    if(!old || t>=1) return next;
    // A handedness correction reverses the local depth axis. Re-express
    // the previous pose in that frame to avoid snapping to new angles.
    const depth=old.sign*next.sign;
    const up=unit(blend(old.up,next.up,t));
    const normal=unit(cross(blend(old.right,next.right,t),up));
    if(len(normal)<.9) return next;
    // Take the short path when a curled joint crosses the -pi/pi boundary.
    // Small measured changes are steadied, deliberate finger motion catches
    // up faster than a slow-moving palm.
    const turn=(a,b)=>{
      const d=Math.atan2(sin(b-a),cos(b-a));
      const step=d*(1-(1-t)**(.58+.72*smooth(Math.abs(d)/.56)));
      return a+clamp(step,-1.28*t,1.28*t);
    };
    return {sign:next.sign,up,right:cross(up,normal),anchor:blend(old.anchor,next.anchor,position),
      thumbDepth:mix((old.thumbDepth??1)*depth,1,t*.6),
      pinch:mix(old.pinch,next.pinch,1-(1-t)**2),
      size:mix(old.size,next.size,t*.37),thumb:mix(old.thumb,next.thumb,t),
      roots:next.roots.map((v,i)=>mix(old.roots[i]*(i%3===2?depth:1),v,t*.6)),
      lateral:next.lateral.map((v,i)=>turn(old.lateral[i],v)),
      angles:next.angles.map((v,i)=>{
        // Four yaw/pitch sets, then three xyz vectors for the thumb.
        const z=i<16?i%4!==0:(i-16)%3===2;
        const previous=old.angles[i]*(z?depth:1);
        return i<16?turn(previous,v):mix(previous,v,t);
      })};
  }

  // The top of a raised thumb often leaves the camera first. Its depth
  // estimate then folds the tip across the knuckles. Use the visible rise
  // to guide only this gesture, keeping the base mobile and the links rigid.
  function steadyThumb(rig,landmarks,aspect){
    const {up,right,sign,angles}=rig;
    const a=landmarks[1], b=landmarks[4];
    const axis=unit([clamp((a.x-b.x)*aspect/Math.max(.02,a.y-b.y),-.48,.48)*.65,1,0]);
    const target=[dot(axis,right),dot(axis,up),dot(axis,cross(right,up))*sign];
    for(let j=0;j<3;j++){
      const k=16+j*3;
      const direction=unit(blend(angles.slice(k,k+3),target,[.46,.76,.84][j]));
      for(let i=0;i<3;i++) angles[k+i]=direction[i];
    }
    rig.thumb=1;
  }

  // Even when fingertips overlap on screen, their estimated depths can
  // disagree. Use forward and backward kinematics with fixed bases to
  // bring the pads together without stretching any links.
  function touchPads(p,amount){
    const across=diff(p[8],p[4]),gap=len(across);
    if(gap<.19) return;
    const offset=.5*(1-.19/gap)*amount;
    function reach(base,lengths,target){
      for(let pass=0;pass<4;pass++){
        p[base+3]=target;
        for(let j=base+2;j>base;j--)
          p[j]=add(p[j+1],unit(diff(p[j],p[j+1])),lengths[j-base]);
        for(let j=base;j<base+3;j++)
          p[j+1]=add(p[j],unit(diff(p[j+1],p[j])),lengths[j-base]);
      }
    }
    reach(1,thumbLengths,add(p[4],across,offset));
    reach(5,indexLengths,add(p[8],across,-offset));
  }

  function articulate({up,right,sign,anchor,angles,roots,lateral,thumb=0,pinch=0,thumbDepth=1},effects){
    const front=cross(right,up).map(v=>sign*v);
    const p=[[0,-1,0],[-.38,-.46,.13]];
    const fold=smooth([1,5,9,13].reduce((s,k)=>s+1-cos(angles[k]),0)/3.25);
    p[1][1]+=.14*fold;
    // Ease the anatomical offset across a corrected palm orientation.
    p[1][2]=(.13+.17*fold)*thumbDepth;
    for(let i=0;i<3;i++)p[1][i]+=clamp((roots[12+i]-p[1][i])*.7,-.22,.22);
    for(let j=0;j<3;j++){
      const v=angles.slice(16+3*j,19+3*j);
      const rest=[[-.74,.56,.24],[-.69,.64,.22],[-.58,.8,.12]][j];
      const opposed=[[-.35,.46,.82],[.22,.60,.77],[.91,.38,.12]][j];
      const target=blend(rest,opposed,fold*(1-thumb));
      target[2]*=thumbDepth;
      const direction=unit(blend(v,target,.045+.04*fold*(1-thumb)));
      p.push(add(p.at(-1),direction,thumbLengths[j]));
    }
    // An occluded fingertip is sometimes placed on its own knuckle. Once
    // a gesture settles, guide only the fingers known to be tucked. The
    // raised fingers and unclassified postures retain all measured angles.
    const {point=0,pair=0,three=0,horns=0,thumb:raised=0}=effects||{};
    const tucked=[raised,raised+point+horns,raised+point+pair+horns,raised+point+pair+three];
    const flexion=[1.38,2.88,3.65];
    fingers.forEach((finger,i)=>{
      let q=roots.slice(3*i,3*i+3);
      p.push(q);
      const amount=clamp(tucked[i]);
      const direction=sin(angles[4*i+1])<-.4?-1:1;
      for(let j=0;j<3;j++){
        let pitch=angles[i*4+j+1];
        let yaw=j===0?angles[i*4]:lateral[2*i+j-1];
        if(amount>.001){
          // Keep a deeper measured bend and draw folded fingers together.
          const delta=flexion[j]-pitch*direction;
          pitch+=direction*amount*.86*Math.max(0,Math.atan2(sin(delta),cos(delta)));
          yaw=mix(yaw,(1.5-i)*.08,amount*.72);
        }
        const yz=cos(yaw);
        q=add(q,[sin(yaw),yz*cos(pitch),yz*sin(pitch)],finger[j+3]);
        p.push(q);
      }
    });
    if(pinch>.001) touchPads(p,pinch);
    const result=p.map(([x,y,z])=>add(add(add(anchor,right,x),up,y),front,z));
    result.sign=sign;
    return result;
  }

  function camera(landmarks,aspect,world,handedness,previous){
    const raw=landmarks.map(({x,y,z})=>[(.5-x)*aspect,.5-y,-z*aspect]);
    const middle=blend(raw[0],blend(raw[9],raw[13],.46),.52);
    const anchor=[clamp(middle[0]*4,-1.7,1.7),clamp(middle[1]*3.2,-1.15,.64),0];
    const metric=world?.length===21?world.map(({x,y,z})=>[-x,-y,-z]):null;
    const valid=metric?.every(v=>v.every(Number.isFinite)) &&
      len(diff(metric[9],metric[0]))>1e-6 && len(diff(metric[17],metric[5]))>1e-6;
    const gestureData=gesture(valid?metric:raw,raw,previous);
    // Frames arrive unflipped. Mirroring X reverses winding for a left hand.
    const rig=measure(valid?register(metric,raw):raw,anchor,handedness==='Left'?-1:1,gestureData);
    if(rig){
      // Use the depth-aware wrist and knuckle spans for a subtle push/pull.
      // Limit scale changes so profile views don't collapse the silhouette.
      const span=.7*len(diff(raw[0],raw[9]))+.45*len(diff(raw[5],raw[17]));
      rig.size=clamp(.66+.84*span,.78,1.07);
      return {rig,pose:articulate(rig),...gestureData};
    }
    const size=len(diff(raw[0],raw[9]))*.7+len(diff(raw[5],raw[17]))*.45;
    const scale=clamp(1.96/(size||.001),4,14);
    const pose=raw.map(q=>add(anchor,diff(q,middle),scale));
    pose.sign=handedness==='Left'?-1:1;
    return {pose,...(valid?gesture(raw,raw,previous):gestureData)};
  }

  // Surface atlas. A row is a closed, oriented cross section. The shader
  // interpolates between neighbouring samples so there are no visible rings.
  const cols=64, rows=48;
  const atlas=new Float32Array(cols*rows*6*4);
  const circle=Array.from({length:cols},(_,i)=>[cos(i*2*PI/cols),sin(i*2*PI/cols)]);
  function section(row,p,x,z,rx,rz,profile) {
    let k=row*cols*4;
    const {lateral,depths}=profile;
    for (let i=0;i<cols;i++) {
      const a=rx*lateral[i], b=rz*depths[i];
      atlas[k++]=p[0]+a*x[0]+b*z[0];
      atlas[k++]=p[1]+a*x[1]+b*z[1];
      atlas[k++]=p[2]+a*x[2]+b*z[2];
      atlas[k++]=1;
    }
  }
  function splineWeights(t) {
    const i=Math.min(2,Math.floor(t)), f=t-i;
    const weights=[0,0,0,0];
    weights[Math.max(0,i-1)]-=.5*f*(1-f)*(1-f);
    weights[i]+=1+.5*f*f*(3*f-5);
    weights[i+1]+=.5*f*(1+f*(4-3*f));
    weights[Math.min(3,i+2)]+=.5*f*f*(f-1);
    return weights;
  }
  // All five chains use the same Catmull-Rom knots and cross sections.
  // Cache their coefficients and the joint profiles outside the render loop.
  const profiles=Array.from({length:rows},(_,i)=>{
    const root=clamp(1-i/4);
    const t=Math.max(0,(i-4)/(rows-5)*3.36);
    const pos=splineWeights(Math.min(3,t));
    const lo=splineWeights(Math.min(2.93,Math.max(0,t-.065)));
    const tangent=splineWeights(Math.min(3,t+.065)).map((v,j)=>v-lo[j]);
    const cap=clamp((t-3)/.36);
    const radius=thumb=>(1.005-.102*t+.081*bell((t-1)*4.3)+.047*bell((t-2)*4.5)
      +.054*bell((t-2.69)*3)+(thumb?.39:.09)*bell(t*1.7))*Math.sqrt(1-cap*cap-root*root);
    const pad=bell((t-2.71)*2.6);
    const nail=bell((t-2.74)*3.05);
    const crease=.115*bell((t-.94)*9)+.07*bell((t-1.96)*10);
    const knuckle=.20*bell((t-1)*5)+.097*bell((t-2)*6);
    const flesh=.079*bell((t-.5)*4)+.089*bell((t-1.46)*5)+.09*pad-crease;
    // Reuse the same pad, crease and knuckle profiles for all ten digits.
    const lateral=Float64Array.from(circle,([u,v])=>u*(1+.115*v*v));
    const depths=Float64Array.from(circle,([u,v])=>{
      // The nail bed flattens the dorsal tip. The opposite pad stays rounded.
      const depth=v*(1+.09*u*u+(v<0?knuckle:flesh)*v*v);
      return v<-.53 ? mix(depth,Math.max(depth,-.84+.12*u*u),nail) : depth;
    });
    return {pos,tangent,cap,root,finger:radius(false),thumb:radius(true),
      lateral,depths,base:bell(t*5),lift:.105*pad,depth:.965-.11*pad};
  });
  function sampleChain(bones,w,out){
    for(let i=0;i<3;i++) out[i]=bones[0][i]*w[0]+bones[1][i]*w[1]+bones[2][i]*w[2]+bones[3][i]*w[3];
  }

  // Palm contours do not change with pose. Bake the pads and creases once.
  const contours=Array.from({length:rows},(_,i)=>{
      // Palm flares out from the wrist. The upper contour meets the four
      // metacarpal heads along an arc, with soft webbing between them.
      const t=i/(rows-1)*1.87-.77;
      const fade=smooth((t+.77)/.42);
      const shift=-.12*Math.min(0,t)**2-.06*bell((t-.39)*4);
      const edge=smooth((t-.91)/.19);
      const width=.508+.373*smooth(t*1.93+.02)+.13*Math.max(0,-t)-.079*edge;
      const depth=.342+.04*sin(6*t)-.107*smooth(t)+.05*Math.max(0,-t);
      const points=circle.map(([u,v])=>{
        // Align the valleys of the webbing with the spaces between knuckles.
        const valley=.5+.5*cos(4*PI*u);
        const bend=smooth(t)*(-.185*u*u-.097*u-.065*valley*edge);
        const thumbPad=bell((u+.54)*2.9)*bell((t-.37)*3.65);
        const lifeline=bell((u+.12+.98*(t-.52)**2)*19)*bell((t-.43)*3.8);
        const pads=.22*thumbPad+.122*bell((u-.65)*3.3)*bell((t-.39)*3.2)
                  -.048*bell(u*3.8)*bell((t-.52)*4)
                  +(.087-.041*valley)*bell((t-.84)*9)
                  -.013*bell((t-.72-.07*u+.06*u*u)*21)
                  -.009*bell((t-.57+.13*u)*22)-.017*lifeline
                  -.011*bell((t-.01-.04*u*u)*19);
        const tendons=.038*cos(13*u-2*t)*smooth(t+.2)+.019*cos(19*u)*bell(t*5)
                  +.056*(1-valley)*bell((t-.88)*8);
        const relief=v>0?pads:tendons;
        const web=.086*bell((t-.45)*5)*smooth(-u);
        return [shift+width*u-web,bend,v*(depth+relief+.11*u*u)*(1-edge),smooth(t)*smooth(u),thumbPad*Math.max(v,0)];
      });
      return {points,fade,t};
  });
  // Reuse scratch vectors while walking all 48 cross sections of each digit.
  function normalizeInto(out,x,y,z){
    const inv=1/(Math.sqrt(x*x+y*y+z*z)||1);
    out[0]=x*inv; out[1]=y*inv; out[2]=z*inv;
  }
  function normalInto(out,a,b){
    normalizeInto(out,a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]);
  }
  function skin(p) {
    const top=blend(p[9],p[13],.46);
    const up=unit(diff(top,p[0]));
    const normal=unit(cross(diff(p[17],p[5]),up));
    const sign=p.sign||1;
    const front=normal.map(x=>x*sign);
    const right=unit(cross(up,normal));
    const scale=clamp((len(diff(top,p[0]))+len(diff(p[17],p[5])))/3.23,.42,1.65);
    const cup=clamp(dot(diff(p[17],top),front)/scale-.065,-.1,.23);
    const thumbLift=clamp(dot(diff(p[2],p[0]),front)/scale-.28,0,.43);
    let k=0;
    for(const {points,fade,t} of contours) {
      const center=blend(p[0],top,t);
      if(t<0){
        // Beyond the tracked wrist, curve the forearm into the debris bed.
        // The tangent at the wrist stays continuous as the hand turns.
        const bend=smooth(-t/.77);
        center[1]=mix(center[1],-2.06,bend*(.38+.62*Math.abs(up[1])));
        center[0]+=bend*(.47*sign-.91*up[0])*scale;
        center[2]-=.22*bend;
      }
      for(let i=0;i<cols;i++) {
        const pt=points[i], x=pt[0], y=pt[1], z=pt[2]+cup*pt[3]+thumbLift*pt[4]*.43;
        for(let j=0;j<3;j++)
          atlas[k++]=center[j]+scale*(right[j]*x+up[j]*y+front[j]*z);
        atlas[k++]=fade;
      }
    }
    const q=[0,0,0], dir=[0,0,0], z=[0,0,0];
    for(let f=0;f<5;f++) {
      const bones=p.slice(f*4+1,f*4+5);
      const radius=[.214,.177,.186,.171,.147][f]*scale;
      // Parallel transport the palm's lateral axis along each bent finger.
      const axis=f===0?unit(cross(diff(bones[1],bones[0]),normal)):right.slice();
      for(let i=0;i<rows;i++) {
        // Round each root back into the palm instead of an open cylinder.
        const profile=profiles[i];
        sampleChain(bones,profile.pos,q);
        sampleChain(bones,profile.tangent,dir);
        normalizeInto(dir,dir[0],dir[1],dir[2]);
        if(dot(axis,axis)<.1 || Math.abs(dot(axis,dir))>.995)
          normalInto(axis,dir,Math.abs(dir[2])<.9?[0,0,1]:[0,1,0]);
        normalInto(z,axis,dir);
        normalInto(axis,dir,z);
        if(sign<0){z[0]*=-1;z[1]*=-1;z[2]*=-1}
        const r=radius*(f===0?profile.thumb:profile.finger);
        const inset=radius*((f===0?.14:.38)*profile.base+profile.root*(f===0?1.44:1.06));
        const offset=f===0?profile.root*.09*scale:0;
        for(let j=0;j<3;j++)
          q[j]+=dir[j]*profile.cap*radius*.9-up[j]*inset+z[j]*r*profile.lift+right[j]*offset;
        section((f+1)*rows+i,q,axis,z,r,r*profile.depth,profile);
      }
    }
    return atlas;
  }
  // A connected surface for the metal, sampled from the same atlas as the dust.
  // Build the connectivity once. Only positions and normals change per frame.
  function createSurface(){
    const sources=[], faces=[], neighbours=[], joins=new Set();
    function vertex(part,row,col){
      const id=sources.length;
      sources.push(4*((part*rows+row)*cols+col));
      neighbours.push(new Set());
      return id;
    }
    function edge(a,b){
      neighbours[a].add(b);
      neighbours[b].add(a);
    }
    function quad(a,b,c,d){
      faces.push(a,b,c,a,c,d);
      edge(a,b); edge(b,c); edge(c,d); edge(d,a);
    }
    function join(a,b,skip=()=>false){
      for(let i=0;i<a.length;i++){
        const j=(i+1)%a.length;
        if(!skip(i)) quad(a[i],b[i],b[j],a[j]);
      }
    }
    const palm=[];
    // The radial side of the palm has a four-by-four opening for the thumb.
    for(let y=0;y<=40;y+=2){
      const ring=Array.from({length:40},(_,j)=>
        y>20 && y<28 && j>15 && j<19 ? -1 : vertex(0,y,Math.round(j*cols/40)));
      if(y) join(palm[y-2],ring,j=>y>20 && y<=28 && j>=15 && j<19);
      palm[y]=ring;
    }
    function digit(part,base,start){
      base.forEach(i=>joins.add(i));
      let prev=base;
      for(let y=start;y<47;y++){
        const next=Array.from({length:16},(_,j)=>vertex(part,y,j*4));
        if(y===start) next.forEach(i=>joins.add(i));
        join(prev,next);
        prev=next;
      }
      const tip=vertex(part,47,0);
      for(let j=0;j<16;j++){
        faces.push(prev[j],tip,prev[(j+1)%16]);
        edge(prev[j],tip);
      }
    }
    const thumb=[];
    for(let j=17;j>15;j--) thumb.push(palm[28][j]);
    for(let y=28;y>20;y-=2) thumb.push(palm[y][15]);
    for(let j=15;j<19;j++) thumb.push(palm[20][j]);
    for(let y=20;y<28;y+=2) thumb.push(palm[y][19]);
    for(let j=19;j>17;j--) thumb.push(palm[28][j]);
    digit(1,thumb,14);
    // Soften the saddle between the thumb and thenar pad over a wider area.
    const saddle=new Set(thumb);
    for(let ring=0;ring<3;ring++){
      for(const v of [...saddle]) for(const j of neighbours[v]) saddle.add(j);
    }

    // Three shared bridges divide the top palm loop into four 16-edge
    // knuckle openings. Adjacent fingers traverse each bridge in reverse.
    const top=palm[40];
    const webs=[6,10,14].map(j=>[top[j],vertex(0,41,Math.round(j*1.6)),
      vertex(0,42,Math.round(j*1.6)),vertex(0,41,64-Math.round(j*1.6)),top[40-j]]);
    const [little,ring,index]=webs;
    digit(2,[...index.slice(0,3).reverse(),...top.slice(15,27),index[3]],6);
    for(const [part,j,left,right] of [[3,10,index,ring],[4,6,ring,little]]){
      digit(part,[...right.slice(0,3).reverse(),...top.slice(j+1,j+4),
        ...left,...top.slice(41-j-4,41-j),right[3]],6);
    }
    digit(5,[...top.slice(0,6),...little,...top.slice(35)],6);

    const indices=new Uint16Array(faces);
    const offsets=new Uint32Array(sources);
    const vertices=new Float32Array(7*sources.length);
    const work=new Float32Array(vertices.length);
    const links=[];
    for(let i=0;i<neighbours.length;i++){
      const adjacent=neighbours[i];
      links.push(i*7,adjacent.size,...Array.from(adjacent,j=>j*7));
    }
    const graph=new Uint32Array(links);
    const weights=Float32Array.from(sources,(_,i)=>saddle.has(i)?.81:joins.has(i)?.64:.23);
    const saddleLinks=[];
    for(const i of saddle){
      saddleLinks.push(i*7,neighbours[i].size,...Array.from(neighbours[i],j=>j*7));
    }
    const patch=new Uint32Array(saddleLinks);
    function relax(src,dest,list){
      for(let k=0;k<list.length;){
        const i=list[k++], count=list[k++], w=weights[i/7]/count;
        let x=0,y=0,z=0;
        for(let n=0;n<count;n++){
          const j=list[k++];
          x+=src[j]-src[i]; y+=src[j+1]-src[i+1]; z+=src[j+2]-src[i+2];
        }
        dest[i]=src[i]+w*x; dest[i+1]=src[i+1]+w*y; dest[i+2]=src[i+2]+w*z;
      }
    }
    function update(data){
      for(let v=0;v<offsets.length;v++){
        const i=7*v,j=offsets[v];
        vertices[i]=data[j]; vertices[i+1]=data[j+1]; vertices[i+2]=data[j+2];
        vertices[i+3]=data[j+3];
        vertices[i+4]=vertices[i+5]=vertices[i+6]=0;
      }
      // Relax the joins more strongly than the creases and distal pads.
      relax(vertices,work,graph); relax(work,vertices,graph);
      for(let pass=0;pass<4;pass++){
        relax(vertices,work,patch); relax(work,vertices,patch);
      }
      // Area-weighted normals are shared across the palm, thumb and webbing.
      for(let k=0;k<indices.length;k+=3){
        const a=7*indices[k], b=7*indices[k+1], c=7*indices[k+2];
        const x=vertices[b]-vertices[a], y=vertices[b+1]-vertices[a+1], z=vertices[b+2]-vertices[a+2];
        const u=vertices[c]-vertices[a], v=vertices[c+1]-vertices[a+1], w=vertices[c+2]-vertices[a+2];
        const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
        for(let j=k;j<k+3;j++){
          const i=7*indices[j]+4;
          vertices[i]+=nx; vertices[i+1]+=ny; vertices[i+2]+=nz;
        }
      }
      return vertices;
    }
    return {indices,vertices,update};
  }
  return {demo, camera, follow, articulate, steadyThumb, gesture, closure, skin, createSurface, cols, rows, clamp, blend, smooth};
})();
