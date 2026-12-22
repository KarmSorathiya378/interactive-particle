'use strict';

const Particles = (() => {
  // Heat breaks through the graphite first at the joints and between plates.
  // Gradients in world space stay smooth when the camera gets close.
  const alloy=`
  float furnace(vec3 p,vec3 n,vec3 center,float heat){
    vec3 q=p-center;
    float field=sin(9.*q.x+1.7*q.y)*sin(q.y*6.5-.9*q.z)
               +.58*sin(11.*q.z+q.x*4.)*cos(7.*q.y+q.x*2.);
    float reach=1.-smoothstep(.53,1.71,length(vec3(q.xy*vec2(.95,.77),.32*q.z)));
    float seam=clamp(.088+.186*field+1.29*(1.-abs(n.z)),.035,1.45);
    return heat*reach*seam;
  }
  vec3 incandescence(float energy){
    float e=clamp(energy,0.,1.5);
    vec3 red=vec3(1.08,.043,.016)*smoothstep(.0,.47,e);
    return red+vec3(.22,.71,.088)*smoothstep(.33,.86,e)+
               vec3(.12,.46,.96)*smoothstep(.69,1.16,e);
  }`;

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
    p.xyz-=normalize(skinNormal+vec3(1e-9))*.012;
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
  ${alloy}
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
    if(tone>mask*.994) discard;
    float edge=pow(1.-abs(dot(n,view)),3.);
    float key=1.-smoothstep(.04,.56,abs(r.x+.37*r.y+.39));
    float light=.055+.088*tone+.36*edge+.15*smoothstep(.5,.94,r.y)+.34*key*smoothstep(-.41,.81,r.y);
    float fire=furnace(position,n,palm,heat)*(.69+.51*tone);
    pixel=vec4(vec3(.96,.965,1.)*light+incandescence(fire),1.);
  }`;

  // Both the full hand and the loose filings can flow through this field.
  // Longitude draws nested belts. Meridians thread the hollow core, like
  // iron filings following the field around a magnetic dipole.
  const fieldOrbit=`
  uniform float orbit, vortex, pinch, three, horns, span;
  const float TAU=6.2831853;
  mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
  vec3 flux(float t,float u,float lane,float wide){
    float R=mix(1.87,2.25,wide);
    float wheel=R*(.70+.29*lane+.03*sin(u*3.+spin*.34));
    float r=R+wheel*cos(t);
    vec3 p=vec3(r*cos(u),wheel*sin(t),r*sin(u));
    // Ease the top of the orbit toward the hand as it rolls sideways.
    p.yz=rot(.26+.083*sin(spin*.41)+.05*orbit-.062*wide)*p.yz;
    p.xy=rot(.256+.048*sin(spin*.53)-.13*twistAngle+.14*wide)*p.xy;
    return palm+vec3(0.,.4,-.18)+p*span;
  }
  vec3 torus(vec4 a,vec4 b,vec3 fuzz){
    float lane=floor(a.w*23.)/22.;
    float t=TAU*a.y+spin*(1.76+.43*lane);
    float u=TAU*lane+spin*.42-.37*sin(t);
    if(b.y<.42){
      u=TAU*a.y+spin*(1.02+.18*lane);
      t=TAU*lane-.32*sin(u*3.+spin*.46);
    }
    return flux(t,u,.65+.34*lane,1.)+(.018+.086*b.w*b.w)*fuzz;
  }
  // A trefoil, a lemniscate, and a small ringed globe. Use continuous
  // weights so a gesture can be reversed halfway through its transition.
  vec3 formationPath(vec3 path,vec4 a,vec4 b,vec3 fuzz,vec3 lag){
    float lane=floor(a.w*11.)/10.;
    float s=TAU*a.y+spin*(1.16+.18*lane);
    vec3 axis=palm+vec3(0.,.49,.08)+lag*.26;
    float spread=.009+.092*b.y*b.y;
    vec3 result=path*(1.-clamp(three+horns+pinch,0.,1.));
    if(three>.0){
      float w=s+spin*.13;
      vec3 p=vec3(sin(w)+2.*sin(2.*w),cos(w)-2.*cos(2.*w),-1.75*sin(3.*w));
      p*=vec3(1.32,.85,1.)*(.81+.25*lane);
      p.yz=rot(.22*sin(spin*.61))*p.yz;
      p.xy=rot(.08-.17*twistAngle+.14*sin(spin*.42))*p.xy;
      result+=three*(axis+p*span+fuzz*spread);
    }
    if(horns>.0){
      float w=TAU*lane+spin*2.1+4.*s;
      vec3 p=vec3(3.67*sin(s),1.24*sin(2.*s),1.23*cos(s));
      p+=vec3(.26*sin(w)*sin(s),.24*sin(w),.32*cos(w));
      p.xy=rot(.09+.1*sin(spin*.44)-.35*twistAngle)*p.xy;
      result+=horns*(axis+p*span+fuzz*spread);
    }
    if(pinch>.0){
      vec3 pole=mix(tips[0],indexTip,.5)+vec3(0.,.1,1.08);
      float orbitScale=span*mix(.78,1.,smoothstep(.70,1.,span));
      float y=a.w*2.-1.;
      float r=sqrt(max(0.,1.-y*y));
      vec3 p=vec3(r*cos(s),y,r*sin(s))*(.96+.035*b.x);
      if(b.x<.52){
        float radius=1.36+lane*1.12+.055*sin(s*3.+2.*lane+spin*.73);
        p=vec3(radius*cos(s),.054*sin(s*2.+lane),radius*sin(s));
        p.yz=rot(.36+.093*sin(spin*.65))*p.yz;
      }
      p.xy=rot(.38+.16*sin(spin*.27)-.51*twistAngle)*p.xy;
      result+=pinch*(pole+p*orbitScale+fuzz*spread*.46);
    }
    return result;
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
  uniform float point, pair, grainScale, activity;
  uniform float formation, coverage;
  uniform float unitSize, time, spin, heat, burst, life;
  in vec4 a;
  in vec4 b;
  in vec4 c;
  out vec4 color;
  out vec3 facet;

  ${alloy}
  ${fieldOrbit}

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
  void main(){
    vec3 accent=vec3(0.);
    float phase=TAU*b.x;
    vec3 axis=vec3(0.,1.,0.);
    float binding=0.;
    float wave=sin(time*(.8+1.1*b.y)+phase);
    float radius=pow(a.z,5.);
    float hot=0.;
    float weight=pow(b.y,3.);
    float glint=pow(max(0.,wave),20.)*step(.91,b.z);
    float unit=unitSize/157.*grainScale;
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
    float air=pow(c.x,7.)*pow(crest,2.)*(1.-.78*activity);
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
        float loose=pow(c.x,20.)*(1.-.69*heat);
        vec3 target=at.xyz+n*(.009*c.y+loose*(.135+.075*wave));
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
        light=mix(light,.034+.22*b.z*b.z+.71*spec+.29*pow(1.-abs(n.z),3.),lift);
        alpha=mix(.37,(.59+.47*radius)*(1.-.25*coverage+.29*loose),lift);
        size*=mix(1.,1.05+.71*loose,lift);
        hot=lift*furnace(at.xyz,n,palm,heat)*(.56+.63*b.z);
        if(vortex>0.){
          float pour=smoothstep(.13*b.x,.71+.26*b.z,vortex)*lift;
          vec3 flow=torus(a,b,c.yzw);
          pos=mix(pos,flow,pour)+c.yzw*4.*pour*(1.-pour)*.39;
          binding*=1.-pour;
          float front=smoothstep(-.8,3.35,flow.z);
          light=mix(light,.057+.26*b.z+.82*front+.32*radius,pour);
          size*=1.+pour*(.14+.91*front);
          alpha=mix(alpha,.51+.41*b.z,pour);
        }
      }
    } else if(a.x<.793){
      float group=floor(a.w*19.);
      float k=group/18.;
      int digit=int(mod(group,5.));
      float angle=TAU*a.y+spin*(1.12+.013*group);
      float spread=.009+.119*weight+.012*sin(angle*4.+group);
      float age=clamp(6.97*k+.24*sin(angle),0.,6.999);
      int sampleIndex=int(age);
      vec3 lag=mix(wake[sampleIndex],wake[sampleIndex+1],fract(age))-knuckle;
      float focus=clamp(point+pair,0.,1.);
      vec3 tip=mix(tips[digit],mix(indexTip,middleTip,pair*mod(group,2.)),focus);
      vec3 up=normalize(tip-wrist+vec3(.001,.01,0.));
      vec3 side=normalize(cross(up,vec3(.001,0.,1.))+vec3(.001));
      vec3 deep=cross(side,up);
      // Cool silver tracks pass over the knuckles and return below the
      // wrist. Cross-link the inner arcs to the fingertips at low charge.
      float longitude=k*TAU+spin*.32+.37*sin(angle+.19*group);
      vec3 path=flux(angle,longitude,.54+.43*b.w,0.);
      float belt=step(.61,a.x);
      if(belt>.5){
        float elevation=-1.31+2.47*k+.22*sin(angle*2.+spin*.25+3.*k);
        path=flux(elevation,angle,.66+.32*k,0.);
      } else {
        float apex=.5-.5*cos(angle);
        vec3 strand=mix(wrist,tip,apex)+up*apex*(.11+.47*k);
        strand+=sin(angle)*span*(.66+1.59*k)*(side*cos(longitude)+deep*sin(longitude));
        path=mix(path,strand,(1.-orbit)*(.25+.75*focus));
      }
      path+=lag*.61-drift*(.12+.42*k)+c.yzw*spread;
      float pulse=.5+.5*sin(angle*4.-spin*7.+group*.86);
      if(a.x>.773 && focus>.001){
        float t=fract(a.y+spin*.51);
        float w=spin*3.7+TAU*(t*2.35+step(.5,b.w)*.5);
        vec3 funnel=indexTip+lag*t*.6+up*t*.69+
          (side*cos(w)+deep*sin(w))*(.04+.94*t);
        vec3 bridge=mix(indexTip,middleTip,t)+sin(t*3.14159)*(up*.43+.17*(side*cos(w)+deep*sin(w)));
        path=mix(path,mix(funnel,bridge,pair/focus)+c.yzw*(.009+.035*weight),focus*(1.-t*t*t));
      }
      if(linkStrength>.001 && a.x>.673 && a.x<.714){
        float t=a.y;
        float w=spin*5.+TAU*(t*2.25+.5*step(.5,b.w));
        vec3 bridge=mix(indexTip,otherTip,t);
        bridge+=sin(t*3.14159)*vec3(.08*sin(w),.29*cos(w)+.18,.27*sin(w));
        path=mix(path,bridge+c.yzw*(.009+.045*weight),linkStrength);
      }
      float shape=clamp(pinch+three+horns,0.,1.);
      if(shape>.0) path=formationPath(path,a,b,c.yzw,lag);
      if(vortex>.0) path=mix(path,torus(a,b,c.yzw),smoothstep(.0,.88,vortex));
      lift=smoothstep(.07,.97,formation);
      // Jets at rest rake the floor in long waves of dust.
      vec3 jet=bed;
      jet.xz=rot(spin*.24)*vec2(cos(angle),sin(angle))*(1.25+4.8*k+spread*c.y);
      jet.z*=.55;
      jet.y=floorY+.14+.084*k+spread*c.z+.19*sin(angle*2.+group*.24+spin*.41)
             +(.24+.45*k)*sin(angle+group*.16+spin*.21);
      pos=mix(jet,path,lift);
      float front=smoothstep(-1.65,2.84,path.z-palm.z);
      float silverBand=.5+.5*sin(angle*9.-spin*6.+k*2.);
      float chrome=.055+.34*b.z*b.z+.47*front+.33*silverBand*silverBand+.33*pulse;
      float luster=.068+.18*b.z+.76*front*front+.31*pulse*pulse;
      light=mix(.17+.86*b.z,mix(luster,chrome,belt),lift);
      alpha=(.26+.65*b.z+.38*pulse)*mix(.53,.64+.30*front,lift);
      alpha*=1.-.26*together;
      size*=mix(1.17,.88+front*(.72+radius*.46)+.26*pulse,lift)*(1.-.16*together);
      if(shape>.0){
        // The shaded side of the planet occludes the distant half of its ring.
        vec3 pole=mix(tips[0],indexTip,.5)+vec3(0.,.1,1.08);
        vec3 n=normalize(path-pole+vec3(.0001));
        float lit=dot(n,vec3(-.58,.68,.45));
        float globe=pinch*step(.52,b.x);
        float face=.057+.084*b.z+1.12*max(0.,lit)+.56*pow(1.-abs(n.z),3.);
        light=mix(light,mix(.06+.25*b.z+.95*front*front+.45*pulse,face,globe),shape);
        alpha=mix(alpha,.66+.36*front,shape);
        size*=1.-.21*shape;
        accent=vec3(pinch,three,horns)*(1.-.7*b.z);
      }
      hot=heat*.05*lift;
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
        size*=.86;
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
    float flight=0.;
    if(burst>0. && life<7.7){
      float delay=.025+.38*b.z*b.z;
      float age=life-delay;
      if(age>=0. && age<dt*3.15 && !reset){
        vec3 dir=normalize(.39*(p-origin)+vec3(1.16,.92,1.05)*c.yzw+vec3(0.,.24,.31));
        v=dir*(3.3+22.*b.w*b.w)*sqrt(burst)*(1.-.33*mass);
      }
      // The fragments keep momentum for more than a second, then reverse
      // in waves. Rebuild from the palm outward instead of cutting to the pose.
      float release=smoothstep(.0,.31,burst)*step(0.,age);
      flight=release*(1.-smoothstep(4.18+.33*b.w,5.74+1.45*b.w,age));
      float pull=1.-smoothstep(3.91+1.17*b.w,5.48+1.62*b.w,age);
      spring=mix(spring,1.16,release*pull);
      v.y-=dt*flight*2.45;
      float fire=1.-smoothstep(.1,4.38,age);
      hot=mix(hot,(.086+1.08*b.x)*fire,flight);
      light=mix(light,.09+.65*b.z+.09*fire+.16*b.x,flight);
      size=mix(size,unit*(1.11+1.82*radius+1.18*b.w),flight);
      alpha=mix(alpha,.48+.31*b.x,flight);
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
    float blur=smoothstep(3.1,7.,pos.z);
    size*=1.+blur*.75;
    alpha*=1.-.66*blur;
    gl_PointSize=clamp(size*1.41,1.13,48.);
    vec3 steel=vec3(.962,.962,1.)*light+vec3(.92)*glint;
    steel*=vec3(1.)+accent.x*vec3(-.7,.17,.51)+accent.y*vec3(.47,-.22,-.63)
                    +accent.z*vec3(-.25,-.49,.63);
    vec3 lit=steel+incandescence(hot);
    color=vec4(lit,alpha*min(1.,size));
    facet=vec3(cos(twist),sin(twist),.36+.64*abs(cos(phase+spin)));
  }`;

  const fragment = `#version 300 es
  precision highp float;
  in vec4 color;
  in vec3 facet;
  out vec4 pixel;
  void main(){
    vec2 uv=gl_PointCoord*2.-1.;
    vec2 p=vec2(dot(uv,facet.xy),dot(uv,vec2(-facet.y,facet.x))/facet.z);
    float border=max(max(abs(p.x),abs(p.y)*1.14),abs(p.y+.6*p.x)*.82);
    float face=smoothstep(-.39,.11,p.x*.47-p.y);
    float glint=smoothstep(.42,.85,border)*step(.0,-p.x-p.y);
    float edge=1.-smoothstep(.59,1.04,border);
    pixel=vec4(color.rgb*(.59+.71*face)+vec3(.35*glint),min(1.,color.a)*edge);
  }`;

  // A second population of sub-pixel filings has no persistent state.
  // Evaluate the streamlines directly so the outer filaments stay fine
  // even when a fast-moving hand pulls the simulated particles behind it.
  const dustVertex=`#version 300 es
  precision highp float;
  uniform vec2 screen;
  uniform vec3 palm, tips[5], indexTip, drift, origin;
  uniform float unitSize, spin, time, formation, twistAngle, life, burst, activity, grainScale;
  in vec4 a,b,c;
  out vec4 tint;
  out vec2 stretch;
  ${fieldOrbit}

  void main(){
    float lane=floor(a.w*15.)/14.;
    float t=a.y*TAU;
    float age=life*(1./3.15);
    float smear=pow(b.z,4.);
    float radius=.72+1.83*pow(a.z,6.);
    float shine=pow(.5+.5*sin(t*7.+spin*3.+b.w*2.),5.);
    float size=radius, alpha=.62, fade=smoothstep(.1,.96,formation);
    vec3 pos=vec3(0.);
    vec3 color=vec3(.12);
    float angle=.48;
    if(fade<1.){
      // A shallow, asymmetrical breaking wave across the resting field.
      float u=2.*a.y-1.;
      float phi=6.28*a.w+spin*.61;
      float crest=.5+.5*sin(3.2*u+spin*.7+1.52*sin(phi));
      float water=.3+1.3*crest+.63*sin(u*2.1-spin*.48);
      float r=sin(phi)*water;
      float h=water*(.49+.46*cos(phi))*(.68+.33*b.y);
      vec3 bed=vec3(6.6*u+r*1.28,h-1.91,1.27*r+2.*b.x-1.);
      bed+=c.yzw*(.013+.136*smear);
      pos=bed;
      alpha=(.16+.41*b.y)*(1.-.83*activity);
      color=vec3(.15+1.11*b.z*b.z+.21*shine);
      size*=1.37;
    }
    if(fade>0.){
      float wide=smoothstep(.05,1.,vortex);
      float shape=clamp(pinch+three+horns,0.,1.);
      float phase=t+spin*(1.6+.34*lane);
      float j=.007+.036*smear;
      vec3 dust;
      // Closed, nested bands. The near side catches the key light, the
      // returning side crosses the bright background as a charcoal stroke.
      if(a.x<.58){
        float track=floor(a.w*8.)/7.;
        float breath=sin(2.*phase+spin*.44+track*2.);
        float r=(1.94+1.75*track+.083*sin(3.*phase+track*1.5))*(1.+.26*wide);
        vec3 p=vec3(cos(phase)*r,.128*breath,sin(phase)*r);
        p.yz=rot(.34+.082*track+.068*sin(spin*.42)+.08*wide+.047*orbit)*p.yz;
        p.xy=rot(.23-.065*twistAngle+.063*sin(spin*.46+track)+.1*wide)*p.xy;
        p.z*=.81;
        dust=palm+vec3(0.,.46,-.12)+span*p+(j+.021+.058*smear+.02*wide)*c.yzw;
      }else{
        float meridian=lane*TAU+.27*spin-.23*sin(phase)+.026*c.x;
        dust=flux(phase,meridian,.91+.052*b.x,wide)+c.yzw*(j+.05*wide*b.y);
        if(a.x>.86){
          float r=1.08+lane*.42;
          float angle=phase+spin*.63;
          vec3 p=vec3(r*cos(angle),r*sin(angle),.86*sin(2.*angle+lane));
          p.xz=rot(spin*.38+lane*TAU)*p.xz;
          dust=mix(palm+p*span+c.yzw*j,dust,wide);
        }
      }
      dust-=drift*(.38+.9*lane);
      if(shape>0.) dust=formationPath(dust,a,b,c.yzw,-drift);
      float front=smoothstep(-1.76,2.43,dust.z-palm.z);
      float highlight=.26*shine+.28*b.w*b.w+.026;
      float light=highlight+(.87-.31*wide)*front*front;
      if(a.x<.58) light+=.29*front-.11;
      vec3 silver=light*vec3(1.,.984,.997);
      if(shape>0.){
        vec3 base=vec3(.08+.71*front+.35*shine+.44*b.w);
        vec3 enamel=vec3(.06,.61,.83)*pinch+vec3(.94,.46,.13)*three+vec3(.49,.27,.94)*horns;
        vec3 chroma=mix(enamel,vec3(1.),b.z*b.z);
        if(pinch>.0 && b.x>.52){
          vec3 n=normalize(dust-mix(tips[0],indexTip,.5)-vec3(0.,.1,1.08));
          base=vec3(.033+.08*b.w+.95*max(0.,dot(n,vec3(-.69,.62,.35)))+.45*pow(1.-abs(n.z),3.));
        }
        silver=mix(silver,base*chroma,shape);
      }
      if(fade<1.) dust=mix(pos,dust,fade)+c.yzw*(fade*(1.-fade));
      pos=dust;
      float ripple=.5+.5*sin(phase*7.-spin*4.8+lane*2.);
      size=radius*(1.29+front*(.83+.35*wide))*(1.-.27*shape);
      color=silver;
      alpha=(.38+.51*b.y)*(.84+.12*front+.23*wide+.11*shape)*fade;
      if(a.x<.58) alpha*=mix(.42+.38*front+.32*ripple,1.,max(shape,wide));
      angle=.27+.68*cos(phase);
    }
    if(burst>0. && age<2.45){
      float ramp=smoothstep(.015,.117,age)*(1.-smoothstep(1.64,2.38,age));
      float t=max(0.,age-.096*b.z);
      vec3 ray=normalize(vec3(c.y,c.z,.17+c.w));
      float outflow=1.-exp(-2.18*t);
      float returnFlow=smoothstep(1.22+.34*b.x,1.98+.37*b.y,t);
      float d=(2.55+9.7*b.w*b.w)*outflow*(1.-returnFlow);
      vec3 fountain=origin+ray*d+.16*c.zwy;
      float flight=ramp*smoothstep(.0,.4,burst);
      pos=mix(pos,fountain,flight);
      float sparkle=pow(.5+.5*sin(time*12.+b.w*38.),7.);
      vec3 hot=mix(vec3(.25,.037,.019),vec3(1.54,1.3,1.07),b.x);
      vec3 blast=mix(hot,vec3(.078+.93*b.x),smoothstep(.47,1.6,t));
      color=mix(color,blast+vec3(sparkle*.58),flight);
      size=mix(size,1.05+2.24*pow(b.y,5.),flight);
      alpha=mix(alpha,.27+.55*a.z,flight);
      angle=mix(angle,atan(ray.y,ray.x),flight);
    }
    float projection=11./max(3.3,11.-pos.z);
    float dof=smoothstep(2.94,6.75,pos.z);
    float width=size*unitSize/112.*grainScale*projection;
    float diameter=max(1.,width)*(1.+1.04*dof);
    gl_PointSize=min(27.,diameter);
    gl_Position=vec4((pos.xy-vec2(0.,.52))*screen*projection,clamp(-pos.z*.1,-.97,.96),1.);
    if(pos.y< -1.89 || pos.z>9.9) gl_Position.x=3.;
    tint=vec4(color,alpha*min(1.,width)*(1.-.53*dof));
    stretch=vec2(cos(angle),-sin(angle));
  }`;
  const dustFragment=`#version 300 es
  precision highp float;
  in vec4 tint;
  in vec2 stretch;
  out vec4 pixel;
  void main(){
    vec2 p=gl_PointCoord*2.-1.;
    float d=dot(p,p)+.94*pow(abs(dot(p,vec2(-stretch.y,stretch.x))),2.);
    pixel=vec4(tint.rgb,tint.a*(1.-smoothstep(.05,1.,d)));
  }`;

  // Heavy debris keeps its own angular momentum and collides with the floor.
  function rubble(count,rand){
    const instances=new Float32Array(count*8);
    const bodies=Array.from({length:count},(_,i)=>{
      const angle=rand()*6.283, radius=.62+Math.sqrt(rand())*6.57;
      const size=.011+.059*rand()**3;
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
        const lift=active && b.orbit ? (.55+1.73*b.seed)*tide*tide : 0;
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
    if(paint>.978) color=mix(color,vec3(.89,.07,.031),.84);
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
          u*side.x*(.92+.57*seed.z)+v*side.y*(.27+.59*seed.w);
    float attached=clamp(length(plate.xyz)-.25,0.,1.);
    float radius=(.007+.020*seed.y*seed.y)*metal*scale*mix(.5,1.,attached);
    if(attached<.05 && seed.z<.4) radius=0.;
    world=settled.xyz+offset*radius;
    base=plate.xyz;
    grade=seed.w;
    fire=plate.w;
    gl_Position=vec4((world.xy-vec2(0.,.52))*screen*11./max(2.6,11.-world.z),-world.z*.1,1.);
  }`;
  const plateFragment=`#version 300 es
  precision highp float;
  ${alloy}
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
    float sky=.025+.093*smoothstep(-.15,.83,r.y)+.052*grade;
    float light=sky+.53*key+.48*rim+.14*smoothstep(.84,.95,r.y);
    float attached=clamp(length(base)-.25,0.,1.);
    vec3 m=normalize(base);
    vec3 soft=reflect(eye,m);
    float falloff=abs(dot(m,eye));
    float keybox=1.-smoothstep(.06,.59,abs(soft.x+.37*soft.y+.39));
    float edgebox=smoothstep(.59,.94,soft.x+.41*soft.y);
    float polish=.048+.62*keybox*smoothstep(-.41,.81,soft.y)+.37*edgebox+.26*pow(1.-falloff,3.);
    light=light*(.42+.4*grade)+attached*(.016+polish*(.57+.86*grade));
    float glow=fire*(.25+grade*.97);
    pixel=vec4(light*vec3(.84,.825,.86)+incandescence(glow),1.);
  }`;

  // Forked discharges are short-lived. Each pair shares a trunk.
  const threadVertex=`#version 300 es
  precision highp float;
  uniform vec2 screen;
  uniform vec3 site, joint, tip;
  uniform float discharge, arcTime, current;
  out vec4 tint;
  out float edge;
  float hash(float t){return fract(sin(t*47.27+2.2)*4121.9)-.5;}
  float crack(float t,float seed){
    float i=floor(t);
    return mix(hash(i+seed),hash(i+1.+seed),fract(t));
  }
  void main(){
    float id=float(gl_InstanceID);
    float t=float(gl_VertexID)/112.;
    edge=0.;
    if(discharge==0.){
      // An occasional spark crawls up the wrist to a moving fingertip.
      vec3 p=mix(mix(site,joint,t),mix(joint,tip,t),t);
      float seed=floor(arcTime*6.);
      float noise=hash(floor(t*19.)+seed)*.124+hash(floor(t*62.)+seed*3.)*.053;
      p.xy+=sin(3.14159*t)*vec2(noise+.098*sin(14.*t+seed),.42*noise);
      gl_Position=vec4((p.xy-vec2(0.,.52))*screen*11./max(3.,11.-p.z),-.94,1.);
      tint=vec4(1.,.98,.91,current*sin(3.14159*t));
      return;
    }
    // Tapered ribbons have a luminous core and a thin corona. They grow
    // along the same path as their parent up to the branching point.
    t=float(gl_VertexID/2)/112.;
    edge=2.*float(gl_VertexID%2)-1.;
    float branch=floor(id*.5);
    float fork=mod(id,2.);
    float seed=branch*113.+floor(discharge*1.64)*13.+floor(site.x*7.)+arcTime;
    float direction=branch*2.47-1.75+.54*hash(seed);
    float u=mix(t,.38+.41*t,fork);
    float reach=(1.24+sqrt(discharge)*2.)*(1.06-.16*branch+.21*hash(seed+4.));
    float lateral=.52*crack(6.*u,seed)+.25*crack(23.*u,seed+7.)
                 +.106*crack(83.*u,seed+11.)+.068*sin(u*19.+seed+discharge*3.);
    lateral*=smoothstep(0.,.18,u);
    lateral+=fork*t*(1.14+hash(seed+1.)+.18*sin(t*12.))*sign(hash(seed+3.));
    float width=(.145-.08*t)*(1.-.51*fork);
    vec2 offset=mat2(cos(direction),sin(direction),-sin(direction),cos(direction))*vec2(u*reach,lateral+edge*width);
    gl_Position=vec4((site.xy+offset-vec2(0.,.52))*screen,-.94,1.);
    float pulse=.87+.13*sin(discharge*12.+branch);
    float fade=(1.-smoothstep(.97,2.76,discharge))*(1.-smoothstep(.66,1.,t));
    tint=vec4(1.,.997,.94,current*pulse*fade*(1.-.53*fork)*(1.-.19*branch));
  }`;
  const threadFragment=`#version 300 es
  precision highp float;
  in vec4 tint;
  in float edge;
  out vec4 pixel;
  void main(){
    float halo=exp(-4.8*edge*edge);
    float core=1.-smoothstep(.12,.32,abs(edge));
    pixel=vec4(tint.rgb,tint.a*(.31*halo+.69*core));
  }`;

  // Defocus the foreground and streak the flash along the impulse direction.
  const postVertex=`#version 300 es
  out vec2 uv;
  void main(){
    uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(uv*2.-1.,0.,1.);
  }`;
  // A half-resolution highlight buffer keeps bloom local to the fragments.
  // Blur in two cheaper buffers instead of repeatedly sampling the full scene.
  const downsample=`#version 300 es
  precision highp float;
  uniform highp sampler2D source;
  uniform float extract;
  in vec2 uv;
  out vec4 pixel;
  void main(){
    vec2 stepUV=vec2(1.)/vec2(textureSize(source,0));
    vec3 color=texture(source,uv).rgb*4.;
    color+=texture(source,uv+stepUV).rgb+texture(source,uv-stepUV).rgb;
    color+=texture(source,uv+stepUV*vec2(1.,-1.)).rgb+texture(source,uv+stepUV*vec2(-1.,1.)).rgb;
    color*=.125;
    if(extract>.5){
      float warm=max(0.,color.r-color.b);
      color*=smoothstep(.41,.97,max(color.r*.93,color.b)+warm*.74);
    }
    pixel=vec4(color,1.);
  }`;
  const postFragment=`#version 300 es
  precision highp float;
  uniform highp sampler2D image, dist, soft, mist;
  uniform float flash, budget, unitSize;
  uniform vec2 focus;
  uniform vec4 sourceA,sourceB;
  uniform vec4 anchorA,anchorB;
  in vec2 uv;
  out vec4 pixel;

  float noise(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  vec3 studio(vec2 scene){
    vec4 src=distance(scene,sourceA.xy)-sourceA.w*6.-anchorA.z*4. <
             distance(scene,sourceB.xy)-sourceB.w*6.-anchorB.z*4.?sourceA:sourceB;
    vec2 point=scene-src.xy;
    float activeHand=max(anchorA.z,anchorB.z);
    float wide=max(anchorA.w,anchorB.w);
    vec2 p=(uv-vec2(.486,.53))*vec2(1.36,1.);
    float vignette=dot(p,p);
    float rim=clamp(.04+vignette*1.58,0.,1.);
    vec3 sky=mix(vec3(.883,.863,.882),vec3(.16,.154,.193),rim);
    sky-=vec3(.158,.154,.14)*(1.-activeHand+.65*wide);
    vec2 studioLight=(uv-vec2(.34,.72))*vec2(1.5,1.);
    sky+=vec3(.22,.213,.214)*exp(-17.*dot(studioLight,studioLight))*(.25+wide+.41*flash);
    sky+=.085*exp(-.57*dot(point,point))*activeHand;
    float heat=src.z;
    float plume=max(heat,src.w);
    float d=dot(point,point);
    vec3 red=mix(vec3(.64,.356,.378),vec3(.783,.426,.312),smoothstep(.13,.96,heat));
    vec3 hot=red*(1.-.92*rim)+vec3(.27,.183,.135)*exp(-.21*d)+.027;
    hot+=vec3(.058,.091,.127)*src.w;
    sky=mix(sky,hot,smoothstep(.0,.88,plume));
    // A hazy horizon resolves into a polished, scratched floor.
    float floorY=scene.y+1.82;
    float floorMix=1.-smoothstep(-.28,.33,floorY);
    float ripple=noise(vec2(floor(scene.x*11.),floor(scene.y*85.)));
    vec3 floorColor=sky*vec3(.51,.515,.55);
    floorColor+=.07*ripple+.10*exp(-7.*abs(floorY+.34));
    float axis=scene.x+.28*(ripple-.5)+.17*sin(scene.y*31.);
    float a=axis-anchorA.x, b=axis-anchorB.x;
    float shadow=max(exp(-.62*a*a)*anchorA.z,exp(-.62*b*b)*anchorB.z);
    floorColor*=1.-.82*shadow;
    float light=max(exp(-1.8*a*a)*sourceA.z,exp(-1.8*b*b)*sourceB.z);
    floorColor+=vec3(.82,.195,.052)*light*(.3+ripple)*exp(-abs(floorY)*.91);
    floorColor*=1.-.47*smoothstep(.24,1.95,-floorY);
    return mix(sky,floorColor,floorMix);
  }
  void main(){
    vec2 size=vec2(textureSize(image,0));
    vec2 texel=1./size;
    vec2 scene=(uv-.5)*size/unitSize+vec2(0.,.52);
    float z=10.-20.*texture(dist,uv).r;
    float floorBlur=1.-smoothstep(-.75,.54,scene.y+1.82);
    float defocus=smoothstep(1.5,5.3,z);
    float radius=.54+(5.51*floorBlur+5.2*defocus)*budget;
    vec2 streak=(uv-focus)*flash*.055;
    vec4 sum=texture(image,uv);
    float taps=1.;
    if((radius>.62 && budget>.4) || flash>.015){
      vec2 q=vec2(.31,0.);
      for(int j=0;j<12;j++){
        float k=(float(j)+.5)/12.;
        q=mat2(-.737,.675,-.675,-.737)*q;
        sum+=texture(image,uv+q*(.7+2.6*k)*texel*radius-streak*(k-.32));
        taps+=1.;
        if(j==5 && budget<.79) break;
      }
    }else if(budget>.46){
      sum+=texture(image,uv+texel*vec2(.44,.31))+texture(image,uv-texel*vec2(.44,.31));
      taps=3.;
    }
    vec4 film=sum/taps;
    vec3 sky=studio(scene);
    vec3 color=film.rgb+vec3(.085,.078,.088)*film.a+sky*(1.-film.a);
    if(budget>.4){
      vec3 glow=texture(soft,uv).rgb*.32+texture(mist,uv).rgb*.64;
      color+=glow*(1.1-.55*color)*vec3(1.1,.95,.86);
    }
    color=mix(color,vec3(.82,.742,.75),.06*film.a+.08*flash);
    color+=(noise(gl_FragCoord.xy)-.5)*.019;
    pixel=vec4(color,1.);
  }`;

  function create(canvas) {
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,powerPreference:'high-performance'});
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
                       'activity','span','vortex','pinch','three','horns','indexTip','middleTip','origin','point','pair','grainScale','formation','coverage','drift','wrist','tips[0]','stamp','elapsed','atlasBase','together','otherTip','linkStrength','twistAngle','wake[0]','knuckle'])
      uniforms[name]=gl.getUniformLocation(program,name);

    const count=216000;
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
    const filings=link(dustVertex,dustFragment);
    const dust={};
    for(const key of ['unitSize','screen','grainScale','activity','span','time','palm','tips[0]',
      'indexTip','twistAngle','drift','origin','spin','formation','life','burst','pinch','three','horns','vortex','orbit'])
      dust[key]=gl.getUniformLocation(filings,key);
    const dustArray=gl.createVertexArray();
    gl.bindVertexArray(dustArray);
    ['a','b','c'].forEach((name,i)=>input(filings,name,randomData,48,i*16));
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
    for(const name of ['screen','site','discharge','joint','tip','arcTime','current'])
      thread[name]=gl.getUniformLocation(threads,name);
    const finish=link(postVertex,postFragment);
    const quad=gl.createVertexArray();
    const scene=gl.createFramebuffer();
    const rgba=gl.createTexture(), depth=gl.createTexture();
    // Unit 0 holds the hand atlas, 1 and 2 hold color and depth.
    const blur=link(postVertex,downsample);
    const bright=gl.getUniformLocation(blur,'extract');
    const source=gl.getUniformLocation(blur,'source');
    const levels=[2,4,8,16].map((factor,i)=>({
      factor,unit:i+3,target:gl.createFramebuffer(),texture:gl.createTexture()
    }));
    const post={};
    gl.useProgram(finish);
    for(const name of ['image','dist','flash','focus','budget','soft','mist','unitSize','sourceA','sourceB','anchorA','anchorB'])
      post[name]=gl.getUniformLocation(finish,name);
    gl.uniform1i(post.image,1);
    gl.uniform1i(post.dist,2);
    gl.uniform1i(post.soft,4);
    gl.uniform1i(post.mist,6);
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
      for(const level of levels){
        level.width=Math.max(1,Math.floor(w/level.factor));
        level.height=Math.max(1,Math.floor(h/level.factor));
        gl.bindFramebuffer(gl.FRAMEBUFFER,level.target);
        gl.activeTexture(gl.TEXTURE0+level.unit);
        gl.bindTexture(gl.TEXTURE_2D,level.texture);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,level.width,level.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
        for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,level.texture,0);
      }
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
    const draw=({hands,time,spin,density,quality=1,metal=1,together,elapsed=0,reduced=false})=>{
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
        const dispersal=Hand.smooth(burst/.31)*Hand.smooth(life/.36)*(1-Hand.smooth((life-5.14)/1.67));
        h.coverage=shell?metal*Hand.smooth((formation-.64)/.36)*(1-dispersal)*(1-Hand.smooth(h.vortex/.42)):0;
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
      gl.uniform1f(uniforms.activity,Math.max(...hands.map(h=>h.formation)));
      gl.uniform1f(uniforms.span,Math.min(1,canvas.width/scale/7.15)*(1-.26*together));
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
        for(const k of ['spin','orbit','vortex','three','horns','pinch','heat','life','burst','point','pair','formation','coverage'])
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
          const fraction=(.06+.67*h.formation)*(1-.96*h.vortex)*Math.min(1,quality*quality*1.42);
          gl.drawArraysInstanced(gl.TRIANGLES,0,24,Math.floor(total*fraction/4));
        }
      }
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.useProgram(filings);
      gl.bindVertexArray(dustArray);
      const activity=Math.max(hands[0].formation,hands[1].formation);
      gl.uniform1f(dust.unitSize,scale);
      gl.uniform2f(dust.screen,2*scale/canvas.width,2*scale/canvas.height);
      gl.uniform1f(dust.grainScale,Math.pow(quality,-.31));
      gl.uniform1f(dust.span,Math.min(1,canvas.width/scale/7.15)*(1-.26*together));
      gl.uniform1f(dust.time,time);
      gl.uniform1f(dust.activity,activity);
      for(let i=0;i<2;i++){
        const h=hands[i];
        if(!h.formation && (activity || i===1)) continue;
        for(let j=0;j<5;j++) tips.set(h.pose[(j+1)*4],3*j);
        gl.uniform3fv(dust['tips[0]'],tips);
        gl.uniform3fv(dust.indexTip,h.pose[8]);
        gl.uniform3fv(dust.palm,h.center);
        gl.uniform3fv(dust.drift,h.drift);
        gl.uniform3fv(dust.origin,h.origin);
        gl.uniform1f(dust.twistAngle,h.pose[9][0]-h.pose[0][0]);
        for(const key of ['spin','orbit','life','burst','formation','pinch','three','horns','vortex'])
          gl.uniform1f(dust[key],h[key]);
        const amount=.57+.43*Math.max(h.vortex,Number(h.life<7.6),1-activity);
        const fine=Math.floor(count*density*amount*(1-.41*together)*Hand.smooth((quality-.29)/.39));
        gl.drawArrays(gl.POINTS,0,fine);
      }
      gl.useProgram(threads);
      gl.bindVertexArray(quad);
      gl.uniform2f(thread.screen,2*scale/canvas.width,2*scale/canvas.height);
      for(const h of hands){
        if(!reduced && h.formation>.92 && h.life>7.5 && h.vortex<.2){
          const phase=time*1.18+h.center[0]*.07;
          const spark=Hand.smooth((Math.cos(phase*3.14)-.62)/.38);
          if(spark<.01) continue;
          gl.uniform1f(thread.discharge,0);
          gl.uniform1f(thread.current,spark*(.67+.33*h.heat));
          gl.uniform1f(thread.arcTime,time);
          gl.uniform3fv(thread.site,h.pose[0]);
          gl.uniform3fv(thread.joint,h.pose[9]);
          gl.uniform3fv(thread.tip,h.pose[h.pair>.5?12:8]);
          gl.drawArrays(gl.LINE_STRIP,0,113);
        }
      }
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      if(quality>.4){
        gl.useProgram(blur);
        let unit=1;
        for(const level of levels){
          gl.bindFramebuffer(gl.FRAMEBUFFER,level.target);
          gl.viewport(0,0,level.width,level.height);
          gl.uniform1i(source,unit);
          gl.uniform1f(bright,Number(unit===1));
          gl.drawArrays(gl.TRIANGLES,0,3);
          unit=level.unit;
        }
        gl.viewport(0,0,canvas.width,canvas.height);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.useProgram(finish);
      gl.bindVertexArray(quad);
      let flash=0, origin=hands[0].origin;
      for(let i=0;i<2;i++){
        const {pose,formation,center,heat,burst,life,origin:site,vortex}=hands[i];
        const envelope=burst*Hand.smooth(life/.52)*(1-Hand.smooth((life-2.01)/3.36));
        const impulse=burst*Hand.smooth(life/.36)*(1-Hand.smooth((life-1.63)/2.68));
        if(envelope>flash){flash=envelope;origin=site}
        const anchor=life<4.4?site:center;
        gl.uniform4f(i?post.sourceB:post.sourceA,anchor[0],anchor[1],heat*formation,impulse);
        gl.uniform4f(i?post.anchorB:post.anchorA,pose[0][0],pose[0][1],formation,vortex);
      }
      gl.uniform1f(post.flash,Math.min(1,flash));
      gl.uniform2f(post.focus,.5+origin[0]*scale/canvas.width,.5+(origin[1]-.52)*scale/canvas.height);
      gl.uniform1f(post.budget,quality);
      gl.uniform1f(post.unitSize,scale);
      gl.drawArrays(gl.TRIANGLES,0,3);
      // The discharge is nearly instantaneous. Keep it sharp while the
      // slower metal fragments streak through the exposure.
      if(!reduced && flash>0){
        gl.enable(gl.BLEND);
        gl.useProgram(threads);
        for(const h of hands){
          if(h.burst<=.28 || h.life<=0 || h.life>=2.76) continue;
          gl.uniform1f(thread.discharge,h.life);
          gl.uniform1f(thread.current,Math.min(1.46,h.burst*1.46));
          gl.uniform1f(thread.arcTime,Math.round((time-h.life/3.15)*5));
          gl.uniform3fv(thread.site,h.origin);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,226,6);
        }
        gl.disable(gl.BLEND);
      }
    };
    return {draw,resize};
  }
  return {create,rubble};
})();
