'use strict';

const Particles = (() => {
  // Both passes sample the same pose. The underlayer gives the particles
  // a depth boundary, so a folded finger can hide the palm behind it.
  const shellVertex = `#version 300 es
  precision highp float;
  in vec4 skinPoint;
  in vec3 skinNormal,restPoint;
  uniform vec2 viewport;
  uniform float unitSize;
  out vec3 normal, position, grain;
  out float fade;
  void main(){
    vec4 p=skinPoint;
    // Recess the dark backing behind the separate flakes.
    p.xyz-=skinNormal*.026;
    normal=normalize(skinNormal+vec3(1e-9));
    position=p.xyz;
    grain=restPoint;
    fade=p.w;
    float project=11./max(6.,11.-p.z);
    vec2 xy=(p.xy-vec2(0.,.52))*project*unitSize*2./viewport;
    // A small depth bias leaves room for the grains embedded in the metal.
    gl_Position=vec4(xy,clamp(-p.z*.1+.003,-.95,.95),1.);
  }`;
  const shellFragment = `#version 300 es
  precision highp float;
  in vec3 normal,position,grain;
  in float fade;
  uniform float coverage,heat,time;
  uniform vec3 palm;
  out vec4 pixel;
  void main(){
    float mask=coverage*smoothstep(.12,.93,fade);
    if(mask<.01) discard;
    vec3 n=normalize(normal);
    vec3 view=normalize(vec3(0.,.52,11.)-position);
    vec3 r=reflect(-view,n);
    // Broken backing seen only between the plates. Fractures follow the rig.
    vec3 grid=(grain+.031*sin(grain.zxy*24.+grain.yzx*7.))*vec3(13.,9.,13.);
    vec3 id=floor(grid);
    vec3 h=fract(id*vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);
    float tone=fract((h.x+h.y)*h.z);
    if(tone>mask*.85) discard;
    float edge=pow(1.-abs(dot(n,view)),3.);
    float key=1.-smoothstep(.04,.56,abs(r.x+.37*r.y+.39));
    float light=.043+.10*tone+.43*edge+.13*smoothstep(.5,.94,r.y)+.26*key*smoothstep(-.41,.81,r.y);
    float fire=heat*exp(-3.6*dot(position.xy-palm.xy,position.xy-palm.xy));
    pixel=vec4(vec3(.96,.965,1.)*light+vec3(2.8,.55,.032)*fire*(.24+tone),1.);
  }`;

  // Both the ribbons and their filings use this same palm-local plane.
  // A small precession keeps the ellipse open even at full charge.
  const fieldOrbit=`
  uniform float orbit;
  vec3 corona(float a,float lane){
    float phase=.35*spin;
    float bend=.21+.19*sin(phase)+.068*lane;
    float tilt=.56+.095*cos(phase*.74)+.055*lane;
    vec3 major=vec3(cos(bend),sin(bend),0.);
    vec3 minor=vec3(-major.y*sin(tilt),major.x*sin(tilt),cos(tilt));
    float r=(2.22-.32*heat+.21*lane+.04*sin(3.*a+phase+lane))*(1.-.26*together);
    return palm+vec3(0.,.14,0.)+r*(cos(a)*major+sin(a)*minor);
  }`;

  // Skin grains, suspended powder, orbital streams and sparks share a draw.
  const vertex = `#version 300 es
  precision highp float;
  uniform highp sampler2D atlas;
  uniform vec2 viewport;
  uniform vec3 palm, indexTip, middleTip, origin, drift, otherTip;
  uniform float atlasBase, together, linkStrength, twistAngle;
  uniform vec3 wake[8];
  uniform vec3 knuckle;
  uniform float stamp, elapsed;
  uniform vec3 wrist, tips[5];
  in vec4 previous, motion;
  out vec4 settled, momentum, plate;
  uniform float point, pair, grainScale;
  uniform float formation, coverage;
  uniform float unitSize, time, spin, heat, burst, life;
  in vec4 a;
  in vec4 b;
  in vec4 c;
  out vec4 color;
  out vec3 facet;

  ${fieldOrbit}
  const float TAU=6.2831853;
  const vec3 silver=vec3(.91,.945,1.);
  const vec3 gold=vec3(1.,.48,.145);

  // Hardware-independent linear sampling of the float atlas.
  vec4 surface(vec2 uv, out vec3 normal) {
    ivec2 xy=ivec2(uv.x,uv.y+atlasBase);
    int next=(xy.x+1)%64;
    vec4 p=texelFetch(atlas,xy,0);
    vec4 q=texelFetch(atlas,ivec2(next,xy.y),0);
    vec4 r=texelFetch(atlas,xy+ivec2(0,1),0);
    vec4 s=texelFetch(atlas,ivec2(next,xy.y+1),0);
    vec2 f=fract(uv);
    vec3 dx=mix(q.xyz-p.xyz,s.xyz-r.xyz,f.y);
    vec3 dy=mix(r.xyz-p.xyz,s.xyz-q.xyz,f.x);
    normal=normalize(cross(dy,dx)+vec3(1e-9));
    return mix(mix(p,q,f.x),mix(r,s,f.x),f.y);
  }
  mat2 rot(float angle) {
    float x=cos(angle),y=sin(angle);
    return mat2(x,y,-y,x);
  }

  void main(){
    float phase=TAU*b.x;
    vec3 axis=vec3(0.,1.,0.);
    float binding=0.;
    float wave=sin(time*(.8+1.1*b.y)+phase);
    float radius=pow(a.z,5.);
    float scatter=burst*life*exp(1.-life);
    float hot=0.;
    float weight=pow(b.y,3.);
    float glint=pow(max(0.,wave),20.)*step(.91,b.z);
    float unit=unitSize/128.*grainScale;
    float size=(.72+2.65*radius)*unit;
    float alpha=.37;
    float light=.08+.49*b.z*b.z;
    float lift=0.;
    float twist=phase+.5*spin*(1.+c.y);
    float floorY=-1.82;

    // Circular flow on the ground plane. Light flakes shear off the crests
    // while heavy pieces roll, bounce and settle nearer the contact shadow.
    float lane=floor(b.w*8.);
    float speed=.27+.052*lane;
    float phi=a.y*TAU+spin*speed;
    float r=.07+pow(a.w,.72)*8.6+.24*sin(phi*3.+lane+spin*.4);
    float crest=.5+.5*sin(2.*phi+lane*.47-spin*.8);
    float air=pow(c.x,6.)*pow(crest,2.);
    vec3 bed=vec3(cos(phi)*r,floorY+.012+abs(c.z)*.048+air*(.7+1.22*b.z),sin(phi)*r*.64);
    bed.y+=.06*crest+.06*abs(sin(spin*2.+phase))*radius;
    vec3 pos=bed;
    float mass=pow(a.z,16.);
    if(a.x<.52){
      float part=a.x<.238?0.:a.x<.296?1.:a.x<.355?2.:a.x<.42?3.:a.x<.478?4.:5.;
      // Each seed keeps its destination, including during interrupted rises.
      if(formation>0.){
        vec3 n;
        vec4 at=surface(vec2(a.w*64.,48.*part+a.y*46.999),n);
        float delay=.295*(part==0.?a.y:.85+a.y*.74)+.089*b.x;
        lift=smoothstep(delay,delay+.43,formation)*at.w;
        float loose=pow(c.x,13.)*(1.-.89*heat);
        vec3 target=at.xyz+n*(.019*c.y+loose*(.092+.053*wave));
        target+=loose*(.09*c.yzw-drift*.92);
        axis=n;
        binding=lift;
        // Converge into a column first, then climb along the forearm.
        float rise=smoothstep(.22,.98,lift);
        vec3 base=vec3(wrist.x,floorY,wrist.z);
        vec3 pull=bed-base;
        pull.xz=rot(-2.1*lift)*pull.xz;
        pos=mix(base,target,rise)+pull*pow(1.-lift,2.5);
        pos+=sin(lift*3.14159)*vec3(.39*cos(phase+spin*3.),.26+.39*b.w,.39*sin(phase+spin*3.));
        float spec=pow(abs(dot(n,normalize(vec3(-.67,.63,.42)))),9.);
        light=mix(light,.055+.38*b.z*b.z+.68*spec+.28*pow(1.-abs(n.z),3.),lift);
        alpha=mix(.37,(.64+.49*radius)*(1.-.29*coverage+.35*loose),lift);
        size*=mix(1.,1.5+.88*loose,lift);
        hot=lift*clamp(heat*exp(-3.35*dot(at.xy-palm.xy,at.xy-palm.xy))*(.61+b.z)+scatter*b.w*.83,0.,1.);
      }
    } else if(a.x<.793){
      // Dipole loops pass through the wrist and fan out from all five tips.
      // Shared phase within each bundle keeps a continuous moving filament.
      float group=floor(a.w*16.);
      float k=group/15.;
      int digit=int(mod(group,5.));
      float angle=TAU*a.y+spin*(1.32+.032*group);
      float spread=.004+.061*weight+.013*pow(.5+.5*sin(angle*4.+group),3.);
      float age=clamp(6.97*k+.24*sin(angle),0.,6.999);
      int sampleIndex=int(age);
      vec3 lag=mix(wake[sampleIndex],wake[sampleIndex+1],fract(age))-knuckle;
      float focus=clamp(point+pair,0.,1.);
      vec3 tip=mix(tips[digit],mix(indexTip,middleTip,pair*mod(group,2.)),focus);
      vec3 root=vec3(wrist.x,-1.73,wrist.z);
      vec3 up=normalize(tip-wrist+vec3(0.,.01,0.));
      vec3 side=normalize(cross(up,vec3(.001,0.,1.)));
      vec3 deep=cross(side,up);
      float twist=.57*group+.25*spin+.17*sin(angle*2.+spin);
      float w=sin(angle);
      float height=.5-.5*cos(angle);
      float arch=(.27+.68*k)*(.78+.22*sin(spin*.62+group));
      float span=(.45+2.64*k)*(1.-.24*together);
      vec3 strand=mix(root,tip,height)+up*arch*height;
      strand+=w*span*(side*cos(twist)+deep*sin(twist));
      strand+=.27*side*sin(angle*2.+twist)+spread*c.yzw;
      // The outer stream wraps around the hand, then narrows as it closes.
      float ring=(1.52+2.31*k+.068*cos(angle*3.+k)+spread*c.y)*(1.-.29*together);
      vec3 belt=vec3(ring*cos(angle),spread*c.z,ring*sin(angle));
      belt.yz=rot(.43+.28*k+.18*sin(.52*spin+k*2.))*belt.yz;
      belt.xy=rot(.21+.17*sin(k*1.4+spin*.47)-twistAngle*.35)*belt.xy;
      belt.y+=.43;
      vec3 path=mix(strand,palm+belt,max(step(.597,a.x),heat));
      path=mix(palm,path,1.-heat*(.63+.11*b.w));
      path+=lag*.64-drift*(.12+.42*k);
      float pulse=.5+.5*sin(angle*4.-spin*7.+group*.86);
      if(a.x>.764 && focus>.001){
        float t=fract(a.y+spin*.42);
        float w=spin*3.7+TAU*(t*2.35+step(.5,b.w)*.5);
        vec3 vortex=indexTip+lag*t*.6+up*t*.94+
          (side*cos(w)+deep*sin(w))*(.06+1.32*t);
        vec3 bridge=mix(indexTip,middleTip,t)+sin(t*3.14159)*(up*.53+.22*(side*cos(w)+deep*sin(w)));
        path=mix(path,mix(vortex,bridge,pair/focus)+c.yzw*(.012+.043*weight),focus);
      }
      // Two pointing hands draw a pair of moving, counterwound streams.
      if(linkStrength>.001 && a.x>.708 && a.x<.738){
        float t=a.y;
        float w=spin*5.+TAU*(t*2.25+.5*step(.5,b.w));
        vec3 bridge=mix(indexTip,otherTip,t);
        bridge+=sin(t*3.14159)*vec3(.08*sin(w),.29*cos(w)+.18,.27*sin(w));
        path=mix(path,bridge+c.yzw*(.009+.045*weight),linkStrength);
      }
      // Reserve the outer flow instead of compressing everything into the fist.
      float shell=orbit*step(.623,a.x);
      float orbitAngle=TAU*a.y-spin*(1.9+.12*floor(k*3.));
      float lane=floor(k*2.999)-1.;
      path=mix(path,corona(orbitAngle,lane)+(.016+.052*weight)*c.yzw,shell);
      lift=smoothstep(.08,.95,formation);
      // Idle jets skim the floor, in a shallow vortex rather than an empty ring.
      vec3 jet=bed;
      jet.xz=rot(spin*.24)*vec2(cos(angle),sin(angle))*(1.25+4.8*k+spread*c.y);
      jet.z*=.5;
      jet.y=floorY+.18+.07*k+spread*c.z+.21*sin(angle*2.+group*.24+spin*.41)
             +(.32+.59*k)*sin(angle+group*.16+spin*.21);
      jet.xy=rot(.15*sin(group*.31+spin*.36))*jet.xy;
      pos=mix(jet,path,lift);
      alpha=(.54+.72*pulse)*(.81+.76*radius)*mix(.65,1.,lift);
      light+=.32*pow(pulse,6.)*b.z;
      float silverBand=.5+.5*sin(angle*9.-spin*6.+k*2.);
      light=mix(light,.26+.51*b.z+.61*silverBand*silverBand+.33*pulse,lift*step(.597,a.x));
      alpha*=.66*(1.-.37*together);
      size*=(1.21+.59*pulse+.86*lift*step(.597,a.x))*(1.-.20*together);
      float spark=pow(.5+.5*cos(orbitAngle*4.+spin*10.-lane),5.);
      light=mix(light,.12+.5*b.z+spark,shell*lift);
      alpha*=1.+shell*.6;
      size*=1.-shell*.19;
      hot=(heat*mix(.68,.18+.76*spark,shell)+scatter*.64)*lift;
    } else {
      // Persistent floor rubble, with a travelling pressure wave and gravity.
      float d=length(bed.xz-origin.xz);
      float kick=max(0.,life-.32*d);
      float arc=max(0.,kick*(1.6-kick))*burst;
      pos.y+=arc*(.4+2.6*b.z);
      pos.xz+=normalize(bed.xz-origin.xz+vec2(.001))*arc*1.4;
      hot=arc;
      size*=.94+mass*.68;
      alpha=.53;
      if(a.x>.96){
        pos.y+=.23+4.64*b.y*b.y;
        light+=.58;
        pos.xz+=.3*c.yw;
        size*=1.14;
        alpha=.24+.38*b.z;
      }
    }
    // The previous frame lives in a second GPU buffer. Use a damped spring
    // toward each target, with stiffer constraints on the bound finger plates.
    // Integrate the homogeneous solution exactly, even after long frames.
    float dt=clamp(elapsed,0.,.065);
    bool reset=previous.w<=0. || time-motion.w>.11 || stamp-previous.w>1.5;
    vec3 v=reset?vec3(0.):motion.xyz;
    vec3 p=reset?pos:previous.xyz;
    float spring=mix(17.+3.*b.y+orbit*30.,115.,binding*binding);
    if(burst>0. && life<4.5){
      float delay=.04+.36*b.z;
      float age=life-delay;
      if(age>=0. && age<dt*3.15 && !reset){
        vec3 dir=normalize(.67*(p-origin)+vec3(1.45,.79,.87)*c.yzw+vec3(0.,.08,.21));
        v=dir*(9.+29.*b.w)*sqrt(burst)*(1.-.42*mass);
      }
      // Free flight and drag give way to magnetic capture at different times.
      float flying=smoothstep(.0,.55,burst)*step(0.,age)*(1.-smoothstep(.77+.57*b.w,2.04+1.83*b.w,age));
      spring=mix(spring,.82,flying);
      v.y-=dt*flying*9.81;
      hot+=flying*(1.-smoothstep(.12,1.74,age))*(.3+.69*b.x);
    }
    float damp=exp(-spring*dt);
    vec3 delta=p-pos, rate=v+spring*delta;
    pos+=(delta+dt*rate)*damp;
    v=(v-dt*spring*rate)*damp;
    if(pos.y<floorY){
      pos.y=floorY;
      v.y=max(v.y,-.33*v.y);
      v.xz*=.91;
    }
    settled=vec4(pos,stamp);
    momentum=vec4(v,time);
    plate=vec4(axis*(.25+binding),hot);
    float projection=11./max(2.6,11.-pos.z);
    vec2 screen=(pos.xy-vec2(0.,.52))*projection*unitSize*2./viewport;
    gl_Position=vec4(screen,clamp(-pos.z*.1,-.95,.95),1.);
    if(alpha<.012) gl_Position.x=3.;
    size*=projection;
    float blur=smoothstep(2.8,7.,pos.z);
    size*=1.+blur*3.6;
    alpha*=1.-.7*blur;
    gl_PointSize=max(1.15,size*1.34);
    vec3 steel=vec3(.91,.94,1.)*light+vec3(.95)*glint;
    vec3 ember=mix(vec3(1.,.14,.012),vec3(1.,.94,.54),b.x*b.x);
    color=vec4(mix(steel,ember,clamp(hot,0.,1.)),alpha*min(1.,size));
    facet=vec3(cos(twist),sin(twist),.3+.7*abs(cos(phase+spin)));
  }`;

  const fragment = `#version 300 es
  precision highp float;
  in vec4 color;
  in vec3 facet;
  out vec4 pixel;
  void main(){
    vec2 uv=gl_PointCoord*2.-1.;
    vec2 p=vec2(dot(uv,facet.xy),dot(uv,vec2(-facet.y,facet.x))/facet.z);
    float border=max(max(abs(p.x),abs(p.y)*1.17),abs(p.y+.6*p.x)*.82);
    if(border>1.) discard;
    float face=step(p.y,p.x*.47-.24);
    float glint=step(.74,border)*step(.0,-p.x-p.y);
    pixel=vec4(color.rgb*(.52+.61*face)+vec3(.62*glint),min(1.,color.a));
  }`;

  // Heavy debris keeps its own angular momentum and collides with the floor.
  function rubble(count,rand){
    const instances=new Float32Array(count*8);
    const bodies=Array.from({length:count},(_,i)=>{
      const angle=rand()*6.283, radius=.62+Math.sqrt(rand())*6.57;
      const size=.012+.071*rand()**3;
      return {x:radius*Math.cos(angle),y:-1.82+size,z:radius*Math.sin(angle)*.51,
        vx:0,vy:0,vz:0,size,angle,radius,tilt:rand()*6.28,rate:.45+rand()*.76,
        roll:angle,omega:0,orbit:i%4===0,seed:rand()};
    });
    let previous=0;
    function step(time,spin,hands){
      const active=Math.max(hands[0].formation,hands[1].formation);
      const dt=Hand.clamp(time-previous,0,.06);
      previous=time;
      for(let i=0;i<count;i++){
        const b=bodies[i];
        // Each orbit follows a stable hand. Both impulses can move the floor.
        const owner=hands[(i>>2)&1];
        const {formation,heat,point,pose,center:palm,burst,life}=owner;
        const tip=pose[8];
        const floor=-1.82+b.size;
        const strength=b.orbit?formation:0;
        const theta=b.angle+spin*b.rate*(b.orbit?.84:.22);
        const reach=point*strength*b.seed;
        const r=b.radius*(1-.42*strength)*(1-.57*heat*formation);
        const near=i%9===1;
        const x=near?-2.96+Math.cos(theta)*1.68:Math.cos(theta)*r+strength*palm[0]+reach*(tip[0]-palm[0]);
        const z=near?2.81+Math.sin(theta)*.58:Math.sin(theta)*r*.58+strength*palm[2];
        const tide=.5+.5*Math.sin(2*theta+spin*.47+b.tilt*.22);
        const lift=active && b.orbit ? (.55+2.23*b.seed)*tide*tide : 0;
        const y=floor+(1-strength)*lift*active+strength*(2+palm[1]+1.85*Math.sin(theta+b.tilt)+reach);
        const pull=(10+strength*17)/(1+6*b.size);
        for(const hand of hands){
          if(hand.life!==0 || hand.burst<=0 || !dt) continue;
          const dx=b.x-hand.origin[0],dz=b.z-hand.origin[2];
          const distance=Math.hypot(dx,dz);
          const impulse=hand.burst*(7+15*b.seed)/((1+8*b.size)*(1+.022*distance*distance));
          const speed=impulse/Math.max(.3,distance);
          b.vx+=dx*speed;
          b.vz+=dz*speed+impulse*.36;
          b.vy+=impulse*(b.orbit ? .61 : 1);
          b.omega+=impulse*1.8;
        }
        const drag=Math.exp(-dt*(life<1.2?1.3:4.9));
        b.vx=(b.vx+dt*pull*(x-b.x))*drag;
        b.vz=(b.vz+dt*pull*(z-b.z))*drag;
        b.vy=(b.vy+dt*(pull*(y-b.y)-9.8*(1-strength)*(b.orbit ? 1-.6*active : 1)))*drag;
        b.x+=dt*b.vx;
        b.y+=dt*b.vy;
        b.z+=dt*b.vz;
        if(b.y<floor){
          b.y=floor;
          if(b.vy<-.8) b.omega-=b.vy;
          b.vy=b.vy<-.8?-b.vy*.34:0;
        }
        b.omega*=Math.exp(-dt*2.4);
        b.roll+=dt*(b.omega+Math.hypot(b.vx,b.vz)*.83);
        const j=i*8;
        instances[j]=b.x; instances[j+1]=b.y; instances[j+2]=b.z; instances[j+3]=b.size;
        instances[j+4]=b.roll; instances[j+5]=b.tilt; instances[j+6]=b.seed;
        instances[j+7]=Math.min(1,heat*strength+burst*life*Math.exp(1-life)*b.seed);
      }
      return instances;
    }
    return step;
  }

  const rockVertex=`#version 300 es
  precision highp float;
  in vec4 center, turn;
  uniform vec2 screen;
  uniform float mirror;
  out vec3 world;
  out float glow,paint;
  // Choose a cross-section for a hex nut, bolt or torn metal flake.
  mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
  void main(){
    int face=gl_VertexID/36;
    int tri=gl_VertexID%6;
    float side=tri==1||tri==2||tri==4?1.:0.;
    int row=(face+(tri==2||tri==4||tri==5?1:0))%4;
    float angle=(float((gl_VertexID/6)%6)+side)*1.04719755;
    float radius=row==0||row==1?1.:.49;
    float height=row==0||row==3?-.41:.41;
    if(turn.z<.34){
      radius=row<2?1.:row==2?.42:0.;
      height=row==0?-.53:row==1?.03:row==2?.11:1.82;
    }
    vec3 p=vec3(cos(angle)*radius,height,sin(angle)*radius);
    if(turn.z>.57) {
      p*=vec3(.57+turn.z,.56,.68);
      p.y+=p.x*.35;
      p.x+=.52*p.z+.43*p.y;
    }
    p.xy=rot(turn.x)*p.xy;
    p.xz=rot(turn.y+turn.x*.67)*p.xz;
    p.yz=rot(turn.y)*p.yz;
    world=center.xyz+p*center.w;
    glow=turn.w;
    paint=turn.z;
    if(mirror>.5) world.y=-3.64-world.y;
    gl_Position=vec4((world.xy-vec2(0.,.52))*screen*11./max(5.,11.-world.z),-world.z*.1,1.);
  }`;
  const rockFragment=`#version 300 es
  precision highp float;
  uniform float mirror;
  in vec3 world;
  in float glow,paint;
  out vec4 pixel;
  void main(){
    vec3 n=normalize(cross(dFdx(world),dFdy(world)));
    vec3 r=reflect(normalize(world-vec3(0.,.52,11.)),n);
    float key=smoothstep(.58,.84,r.y)+.75*(1.-smoothstep(.05,.22,abs(r.x+.32*r.y+.5)));
    float sky=.098+.32*abs(r.y)+key*.86;
    vec3 color=vec3(.94,.96,1.)*sky+glow*vec3(1.,.21,.02);
    if(paint>.967) color=mix(color,vec3(.89,.07,.031),.84);
    float alpha=mirror>.5?.48*exp(-2.7*abs(world.y+1.82)):1.;
    pixel=vec4(color,alpha);
  }`;

  // Cut plates follow exactly the same simulated positions as the grains.
  // A skewed octahedron gives every plate two bevels and a broken silhouette.
  const plateVertex=`#version 300 es
  precision highp float;
  in vec4 settled, plate, seed;
  uniform vec2 screen;
  uniform float metal, spin, formation, scale;
  out vec3 world, base;
  out float fire, grade;
  const vec2 rim[4]=vec2[4](vec2(-1.,-.35),vec2(.34,-1.),vec2(.94,.23),vec2(-.31,1.));
  void main(){
    int corner=gl_VertexID%3;
    int edge=(gl_VertexID/3)%4;
    float a=seed.x*6.2831853+(1.-formation)*spin*(1.+seed.w);
    vec3 n=normalize(plate.xyz+.13*vec3(sin(a),cos(a),seed.z-.5));
    vec3 x=normalize(cross(n,abs(n.z)<.95?vec3(0.,0.,1.):vec3(0.,1.,0.)));
    vec3 y=cross(n,x);
    vec3 u=x*cos(a)+y*sin(a);
    vec3 v=cross(n,u);
    vec2 side=rim[(edge+corner)%4];
    vec3 offset=corner==2?n*(gl_VertexID<12?.42:-.52)+u*(seed.z-.5)*.5:
          u*side.x*(.97+.68*seed.z)+v*side.y*(.27+.59*seed.w);
    float attached=clamp(length(plate.xyz)-.25,0.,1.);
    float radius=(.012+.035*seed.y*seed.y)*metal*scale*mix(.5,1.,attached);
    if(attached<.05 && seed.z<.4) radius=0.;
    world=settled.xyz+offset*radius;
    base=plate.xyz;
    grade=seed.w;
    fire=plate.w;
    gl_Position=vec4((world.xy-vec2(0.,.52))*screen*11./max(2.6,11.-world.z),-world.z*.1,1.);
  }`;
  const plateFragment=`#version 300 es
  precision highp float;
  in vec3 world, base;
  in float fire, grade;
  out vec4 pixel;
  void main(){
    vec3 n=normalize(cross(dFdx(world),dFdy(world)));
    vec3 eye=normalize(world-vec3(0.,.52,11.));
    vec3 r=reflect(eye,n);
    float band=abs(r.x+.32*r.y+.51);
    float key=(1.-smoothstep(.026,.18,band))*smoothstep(-.37,.47,r.y);
    float rim=smoothstep(.87,.98,r.x-.1*r.y);
    float sky=.025+.14*smoothstep(-.15,.83,r.y)+.052*grade;
    float light=sky+.79*key+.73*rim+.18*smoothstep(.84,.95,r.y);
    float attached=clamp(length(base)-.25,0.,1.);
    vec3 m=normalize(base);
    vec3 soft=reflect(eye,m);
    float falloff=abs(dot(m,eye));
    float keybox=1.-smoothstep(.06,.59,abs(soft.x+.37*soft.y+.39));
    float edgebox=smoothstep(.59,.94,soft.x+.41*soft.y);
    float polish=.048+.62*keybox*smoothstep(-.41,.81,soft.y)+.37*edgebox+.26*pow(1.-falloff,3.);
    light=light*(.55+.54*grade)+attached*(.036+polish*(.39+.73*grade));
    float glow=fire*(.19+grade*grade*1.34);
    pixel=vec4(light*vec3(1.,.975,.998)+vec3(1.5,.265,.021)*glow+vec3(.46,.51,.18)*pow(glow,3.),1.);
  }`;

  // Fine lines connect the bright grains in the rotating bands.
  const threadVertex=`#version 300 es
  precision highp float;
  uniform vec2 screen;
  uniform vec3 wrist, palm, tips[5], drift, wake[8], knuckle;
  uniform float spin, heat, scatter, focus, pair, formation, together;
  uniform vec3 site;
  uniform float discharge;
  ${fieldOrbit}
  out vec4 tint;
  float hash(float t){return fract(sin(t*47.27+2.2)*4121.9)-.5;}
  void main(){
    float id=float(gl_InstanceID);
    float group=floor(id/6.);
    float w=fract(id/6.)-.4167;
    float k=group/14.;
    float t=float(gl_VertexID)/112.;
    if(discharge>0.){
      // Short branching discharges share a trunk, then separate along the wave.
      float branch=floor(id*.5);
      float direction=branch*2.399+.75;
      float arc=mod(id,2.);
      float u=t*(1.-arc*.39);
      float j=branch*113.+floor(discharge*6.)*13.;
      float lateral=.125*hash(floor(u*83.)+j)+.18*hash(floor(u*17.)+j)+
        .125*sin(u*17.+j)+.19*sin(u*7.+branch)+arc*max(0.,u-.33)*2.2;
      float reach=(1.11+discharge*2.4)*(.94+hash(branch));
      vec2 offset=mat2(cos(direction),sin(direction),-sin(direction),cos(direction))*vec2(u*reach,lateral);
      gl_Position=vec4((site.xy+offset-vec2(0.,.52))*screen,-.94,1.);
      tint=vec4(1.,.98,.86,(1.-t)*(1.-smoothstep(.2,.82,discharge)));
      return;
    }
    float a=t*6.2831853;
    float v=spin*(1.2+.021*group);
    int j=int(mod(group,5.));
    vec3 tip=mix(tips[j],mix(tips[1],tips[2],pair*mod(group,2.)),focus);
    vec3 root=mix(vec3(wrist.x,-1.79,wrist.z),wrist,.09);
    vec3 up=normalize(tip-wrist+vec3(.001,.001,0.));
    vec3 side=normalize(cross(up,vec3(0.,0.,1.)));
    vec3 deep=cross(side,up);
    float tilt=group*1.19+.39*v+.061*w+.18*sin(a*2.+v);
    float apex=.5-.5*cos(a);
    vec3 pos=mix(root,tip,apex);
    float height=.27+.73*k+.108*w+.21*sin(v*.37+group);
    pos+=up*apex*height;
    vec3 bend=sin(a)*(side*cos(tilt)+deep*sin(tilt))*(.79+k*2.31+.22*w);
    bend+=side*.23*sin(2.*a+tilt);
    pos+=bend*(1.-.29*together);
    if(group>4.5){
      float r=1.53+(group-5.)*.23+.102*w;
      r*=(1.-.29*together);
      float tilt=.42+.27*k+.18*sin(spin*.52+k*2.);
      float turn=.21+.17*sin(k*1.4+spin*.47)-.35*(knuckle.x-wrist.x);
      vec3 major=vec3(cos(turn),sin(turn),0.);
      vec3 minor=vec3(-major.y*sin(tilt),major.x*sin(tilt),cos(tilt));
      pos=palm+vec3(0.,.43,0.)+(cos(a)*major+sin(a)*minor)*(r+.066*sin(a*3.+k+.2*w));
    }
    int tap=1+int(mod(group,7.));
    pos+=sin(a)*sin(a)*(wake[tap]-knuckle-drift)*.77;
    pos=mix(pos,palm,heat*(.57+.18*k));
    float shell=orbit*step(5.,group);
    float lane=mod(group,3.)-1.+.24*w;
    pos=mix(pos,corona(a,lane),shell);
    float pulse=.5+.5*sin(a*3.-v*5.+group+.82*w);
    pulse=mix(pulse,.5+.5*cos(a*4.+spin*2.-lane),shell);
    float intensity=(.055+.32*pulse*pulse)*(1.-.42*abs(w))*(1.-.38*together);
    float light=.12+1.02*smoothstep(.44,.88,pulse);
    float fade=smoothstep(.38,.92,formation)*(1.-smoothstep(.01,.36,scatter));
    vec3 fire=vec3(1.,.26,.032)*heat;
    tint=vec4(mix(vec3(light)+fire,vec3(.19+.64*pulse)+fire*(.6+pulse),shell),
              intensity*fade*(1.+shell*.63));
    if(pos.y< -1.82) tint.a=0.;
    gl_Position=vec4((pos.xy-vec2(0.,.52))*screen*11./max(3.,11.-pos.z),-pos.z*.1,1.);
  }`;
  const threadFragment=`#version 300 es
  precision highp float;
  in vec4 tint;
  out vec4 pixel;
  void main(){pixel=tint;}`;

  // Defocus the foreground and streak the flash along the impulse direction.
  const postVertex=`#version 300 es
  out vec2 uv;
  void main(){
    uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(uv*2.-1.,0.,1.);
  }`;
  const postFragment=`#version 300 es
  precision highp float;
  uniform highp sampler2D image, dist;
  uniform float flash, budget;
  uniform vec2 focus;
  in vec2 uv;
  out vec4 pixel;
  void main(){
    vec2 texel=1./vec2(textureSize(image,0));
    float z=10.-20.*texture(dist,uv).r;
    float floorBlur=1.-smoothstep(.02,.235,uv.y);
    float defocus=smoothstep(1.65,5.3,z);
    float radius=.52+(5.51*floorBlur+5.2*defocus)*budget;
    vec2 streak=(uv-focus)*flash*.054;
    vec4 sum=texture(image,uv);
    float taps=1.;
    if(budget<.42 && flash<.04){pixel=sum; return;}
    if(radius>.62 || flash>.03){
      vec2 q=vec2(.31,0.);
      for(int j=0;j<12;j++){
        float k=(float(j)+.5)/12.;
        q=mat2(-.737,.675,-.675,-.737)*q;
        sum+=texture(image,uv+q*(.7+2.6*k)*texel*radius-streak*(k-.32));
        taps+=1.;
        if(j==5 && budget<.79) break;
      }
    }else{
      sum+=texture(image,uv+texel*vec2(.35,.28))+texture(image,uv-texel*vec2(.35,.28));
      taps=3.;
    }
    pixel=sum/taps;
    // Lift the in-focus blacks into graphite. Keep the ground cooler.
    pixel.rgb+=vec3(.094,.087,.105)*pixel.a;
    float warm=max(0.,pixel.r-pixel.b);
    pixel.rgb+=vec3(.08,.12,.10)*warm;
  }`;

  function create(canvas) {
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:true,premultipliedAlpha:true});
    if(!gl) throw new Error('WebGL 2 is unavailable. Enable hardware acceleration or try another browser.');
    function compile(program,type,source){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    function link(vs,fs,outputs){
      const result=gl.createProgram();
      compile(result,gl.VERTEX_SHADER,vs);
      compile(result,gl.FRAGMENT_SHADER,fs);
      if(outputs) gl.transformFeedbackVaryings(result,outputs,gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(result);
      if(!gl.getProgramParameter(result,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(result));
      return result;
    }
    const program=link(vertex,fragment,['settled','momentum','plate']);
    const plates=link(plateVertex,plateFragment);
    const plateUniforms={};
    for(const key of ['screen','metal','spin','formation','scale'])
      plateUniforms[key]=gl.getUniformLocation(plates,key);
    let shell;
    try {shell=link(shellVertex,shellFragment)}
    catch(err){console.warn('Silver surface unavailable. Using particles only.',err)}
    const surfaceUniforms={};
    if(shell){
      for(const name of ['viewport','unitSize','coverage','time','heat','palm'])
        surfaceUniforms[name]=gl.getUniformLocation(shell,name);
    }
    const uniforms={};
    for(const name of ['viewport','unitSize','time','spin','orbit','heat','burst','life','palm',
                       'indexTip','middleTip','origin','point','pair','grainScale','formation','coverage','drift','wrist','tips[0]','stamp','elapsed','atlasBase','together','otherTip','linkStrength','twistAngle','wake[0]','knuckle'])
      uniforms[name]=gl.getUniformLocation(program,name);

    const count=104000;
    const seeds=new Float32Array(count*12);
    let seed=314159;
    const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    for(let i=0;i<seeds.length;i++) seeds[i]=i%12<9?rand():(rand()+rand()+rand()-1.5)*1.68;
    // Every fourth grain has a solid plate. Stratify by destination so all
    // fingers receive plates even when automatic quality lowers the count.
    for(let i=0;i<count;i++) {
      const v=seeds[i*12];
      seeds[i*12]=i%4 ? (v<.36?v*.52/.36:.52+(v-.36)*.75) : v*.52;
    }
    const surface=gl.createVertexArray();
    gl.bindVertexArray(surface);
    const mesh=Hand.createSurface();
    const points=gl.createBuffer();
    if(shell){
      function attribute(name,size,offset){
        const loc=gl.getAttribLocation(shell,name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc,size,gl.FLOAT,false,28,offset);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,mesh.update(Hand.skin(Hand.demo(0,0,0,0))),gl.STATIC_DRAW);
      attribute('restPoint',3,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,points);
      gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices.byteLength,gl.DYNAMIC_DRAW);
      attribute('skinPoint',4,0);
      attribute('skinNormal',3,16);
    }
    const randomData=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,randomData);
    gl.bufferData(gl.ARRAY_BUFFER,seeds,gl.STATIC_DRAW);
    function input(program,name,buffer,stride,offset,divisor=0){
      const id=gl.getAttribLocation(program,name);
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.enableVertexAttribArray(id);
      gl.vertexAttribPointer(id,4,gl.FLOAT,false,stride,offset);
      gl.vertexAttribDivisor(id,divisor);
    }
    const half=count/2;
    const banks=[0,1].map(()=>{
      const data=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,data);
      gl.bufferData(gl.ARRAY_BUFFER,count*48,gl.DYNAMIC_COPY);
      const grains=gl.createVertexArray();
      gl.bindVertexArray(grains);
      ['a','b','c'].forEach((name,i)=>input(program,name,randomData,48,i*16));
      input(program,'previous',data,48,0);
      input(program,'motion',data,48,16);
      const chunks=[0,1].map(i=>{
        const array=gl.createVertexArray();
        gl.bindVertexArray(array);
        const offset=i*half*48;
        input(plates,'settled',data,192,offset,1);
        input(plates,'plate',data,192,offset+32,1);
        input(plates,'seed',randomData,192,offset+16,1);
        return array;
      });
      return {data,grains,chunks};
    });
    const tips=new Float32Array(15);
    let frame=0;
    const rockCount=820;
    const simulate=rubble(rockCount,rand);
    const rocks=link(rockVertex,rockFragment);
    const rockScreen=gl.getUniformLocation(rocks,'screen');
    const rockMirror=gl.getUniformLocation(rocks,'mirror');
    const rockArray=gl.createVertexArray(), rockData=gl.createBuffer();
    gl.bindVertexArray(rockArray);
    gl.bindBuffer(gl.ARRAY_BUFFER,rockData);
    gl.bufferData(gl.ARRAY_BUFFER,rockCount*32,gl.DYNAMIC_DRAW);
    for(const [i,key] of ['center','turn'].entries()){
      const id=gl.getAttribLocation(rocks,key);
      gl.enableVertexAttribArray(id);
      gl.vertexAttribPointer(id,4,gl.FLOAT,false,32,i*16);
      gl.vertexAttribDivisor(id,1);
    }
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,Hand.cols,Hand.rows*12);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    const threads=link(threadVertex,threadFragment);
    const thread={};
    for(const name of ['screen','wrist','palm','tips[0]','drift','wake[0]','knuckle','spin','orbit','heat',
      'scatter','focus','pair','formation','together','site','discharge']) thread[name]=gl.getUniformLocation(threads,name);
    const finish=link(postVertex,postFragment);
    const quad=gl.createVertexArray();
    const scene=gl.createFramebuffer();
    const rgba=gl.createTexture(), depth=gl.createTexture();
    const post={};
    gl.useProgram(finish);
    for(const name of ['image','dist','flash','focus','budget'])
      post[name]=gl.getUniformLocation(finish,name);
    gl.uniform1i(post.image,1);
    gl.uniform1i(post.dist,2);
    let scale;
    function resize(){
      const dpr=Math.min(devicePixelRatio,2,2400/Math.max(innerWidth,innerHeight));
      const w=canvas.width=Math.round(innerWidth*dpr), h=canvas.height=Math.round(innerHeight*dpr);
      gl.viewport(0,0,w,h);
      gl.bindFramebuffer(gl.FRAMEBUFFER,scene);
      for(const [i,texture] of [rgba,depth].entries()){
        gl.activeTexture(gl.TEXTURE1+i);
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texImage2D(gl.TEXTURE_2D,0,i?gl.DEPTH_COMPONENT24:gl.RGBA8,w,h,0,
          i?gl.DEPTH_COMPONENT:gl.RGBA,i?gl.UNSIGNED_INT:gl.UNSIGNED_BYTE,null);
        for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D,key,i?gl.NEAREST:gl.LINEAR);
        for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,i?gl.DEPTH_ATTACHMENT:gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      }
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
        throw Error('Scene framebuffer unavailable');
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.activeTexture(gl.TEXTURE0);
      scale=Math.min(h/6.82,w/5.12);
      if(shell){
        gl.useProgram(shell);
        gl.uniform2f(surfaceUniforms.viewport,w,h);
        gl.uniform1f(surfaceUniforms.unitSize,scale);
      }
      gl.useProgram(program);
      gl.uniform2f(uniforms.viewport,w,h);
      gl.uniform1f(uniforms.unitSize,scale);
    }
    resize();
    const draw=({hands,time,spin,density,quality=1,metal=1,together,elapsed=0})=>{
      gl.bindFramebuffer(gl.FRAMEBUFFER,scene);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      // Upload each atlas before the shared CPU scratch buffer is reused.
      // Draw both surfaces first so a finger can pass behind the other hand.
      for(let i=0;i<2;i++){
        const h=hands[i];
        const {pose,formation,heat,life,burst}=h;
        h.center=Hand.blend(pose[0],pose[9],.54);
        const scatter=burst*life*Math.exp(1-life);
        h.coverage=shell?metal*Hand.smooth((formation-.64)/.36)*(1-Hand.smooth(scatter/.68)):0;
        if(!formation) continue;
        const atlas=Hand.skin(pose);
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,i*Hand.rows*6,Hand.cols,Hand.rows*6,gl.RGBA,gl.FLOAT,atlas);
        if(h.coverage<=.01) continue;
        gl.disable(gl.BLEND);
        gl.useProgram(shell);
        gl.bindVertexArray(surface);
        gl.uniform3fv(surfaceUniforms.palm,h.center);
        gl.uniform1f(surfaceUniforms.time,time);
        gl.uniform1f(surfaceUniforms.heat,heat);
        gl.uniform1f(surfaceUniforms.coverage,h.coverage);
        gl.bindBuffer(gl.ARRAY_BUFFER,points);
        gl.bufferSubData(gl.ARRAY_BUFFER,0,mesh.update(atlas));
        gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_SHORT,0);
      }
      gl.enable(gl.BLEND);
      gl.useProgram(rocks);
      gl.bindVertexArray(rockArray);
      gl.bindBuffer(gl.ARRAY_BUFFER,rockData);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,simulate(time,spin,hands));
      gl.uniform2f(rockScreen,2*scale/canvas.width,2*scale/canvas.height);
      gl.depthMask(false);
      gl.uniform1f(rockMirror,1);
      gl.drawArraysInstanced(gl.TRIANGLES,0,144,Math.floor(rockCount*density*Math.min(1,quality**2)));
      gl.depthMask(true);
      gl.uniform1f(rockMirror,0);
      gl.drawArraysInstanced(gl.TRIANGLES,0,144,Math.floor(rockCount*density*Math.min(1,quality**2)));
      gl.depthMask(false);
      gl.useProgram(program);
      const src=banks[frame%2], dst=banks[1-frame%2];
      gl.bindVertexArray(src.grains);
      gl.uniform1f(uniforms.stamp,++frame);
      gl.uniform1f(uniforms.elapsed,elapsed);
      gl.uniform1f(uniforms.time,time);
      gl.uniform1f(uniforms.together,together);
      gl.uniform1f(uniforms.linkStrength,together*hands[0].point*hands[1].point);
      gl.uniform1f(uniforms.grainScale,Math.pow(quality,-.4));
      const total=Math.floor(count*density*.5*Hand.clamp(.64+2.4*(quality-.5),.36,1));
      for(let i=0;i<2;i++){
        const h=hands[i], other=hands[1-i];
        gl.uniform3fv(uniforms.palm,h.center);
        gl.uniform3fv(uniforms.drift,h.drift);
        gl.uniform3fv(uniforms['wake[0]'],h.trail);
        gl.uniform3fv(uniforms.knuckle,h.pose[9]);
        gl.uniform3fv(uniforms.wrist,h.pose[0]);
        for(let j=0;j<5;j++) tips.set(h.pose[(j+1)*4],3*j);
        gl.uniform3fv(uniforms['tips[0]'],tips);
        gl.uniform3fv(uniforms.indexTip,h.pose[8]);
        gl.uniform3fv(uniforms.middleTip,h.pose[12]);
        gl.uniform3fv(uniforms.otherTip,other.pose[8]);
        gl.uniform3fv(uniforms.origin,h.origin);
        gl.uniform1f(uniforms.atlasBase,i*Hand.rows*6);
        gl.uniform1f(uniforms.twistAngle,h.pose[9][0]-h.pose[0][0]);
        for(const k of ['spin','orbit','heat','life','burst','point','pair','formation','coverage'])
          gl.uniform1f(uniforms[k],h[k]);
        const start=i*half;
        gl.bindBufferRange(gl.TRANSFORM_FEEDBACK_BUFFER,0,dst.data,start*48,half*48);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS,start,total);
        gl.endTransformFeedback();
      }
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);
      if(metal>0){
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.useProgram(plates);
        gl.uniform2f(plateUniforms.screen,2*scale/canvas.width,2*scale/canvas.height);
        gl.uniform1f(plateUniforms.metal,metal);
        gl.uniform1f(plateUniforms.scale,Math.min(1.38,Math.pow(.85/density,.29))*(1.-.23*together));
        for(let i=0;i<2;i++){
          const h=hands[i];
          gl.uniform1f(plateUniforms.spin,h.spin);
          gl.uniform1f(plateUniforms.formation,h.formation);
          gl.bindVertexArray(dst.chunks[i]);
          const fraction=(.18+.82*h.formation)*Math.min(1,quality*quality*1.42);
          gl.drawArraysInstanced(gl.TRIANGLES,0,24,Math.floor(total*fraction/4));
        }
      }
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.useProgram(threads);
      gl.bindVertexArray(quad);
      gl.uniform2f(thread.screen,2*scale/canvas.width,2*scale/canvas.height);
      gl.uniform1f(thread.together,together);
      for(const h of hands){
        const scatter=h.burst*h.life*Math.exp(1-h.life);
        if(h.burst>.28 && h.life>0 && h.life<.82){
          gl.uniform1f(thread.discharge,h.life);
          gl.uniform3fv(thread.site,h.origin);
          gl.drawArraysInstanced(gl.LINE_STRIP,0,113,12);
        }
        if(h.formation<.38 || scatter>.36) continue;
        gl.uniform1f(thread.discharge,0);
        gl.uniform3fv(thread.wrist,h.pose[0]);
        gl.uniform3fv(thread.palm,h.center);
        gl.uniform3fv(thread.knuckle,h.pose[9]);
        gl.uniform3fv(thread.drift,h.drift);
        gl.uniform3fv(thread['wake[0]'],h.trail);
        for(let j=0;j<5;j++) tips.set(h.pose[4*(j+1)],j*3);
        gl.uniform3fv(thread['tips[0]'],tips);
        gl.uniform1f(thread.focus,Math.min(1,h.point+h.pair));
        gl.uniform1f(thread.scatter,scatter);
        for(const key of ['heat','spin','orbit','pair','formation'])gl.uniform1f(thread[key],h[key]);
        gl.drawArraysInstanced(gl.LINE_STRIP,0,113,90);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(finish);
      gl.bindVertexArray(quad);
      const impulse=hands.map(h=>h.burst*h.life*Math.exp(1-h.life));
      const origin=hands[impulse[0]>=impulse[1]?0:1].origin;
      gl.uniform1f(post.flash,Math.min(1,Math.max(...impulse)));
      gl.uniform2f(post.focus,.5+origin[0]*scale/canvas.width,.5+(origin[1]-.52)*scale/canvas.height);
      gl.uniform1f(post.budget,quality);
      gl.drawArrays(gl.TRIANGLES,0,3);
      return hands.map(({center})=>[50+center[0]*scale*100/canvas.width,50+(.52-center[1])*scale*100/canvas.height]);
    };
    return {draw,resize};
  }
  return {create,rubble};
})();
