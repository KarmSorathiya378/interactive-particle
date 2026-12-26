'use strict';

// Detector order can change on every frame. Match both possibilities as a
// pair so a confident match cannot leave the other hand in the wrong slot.
function createMatcher(){
  const slots=[null,null];
  return (hands,aspect,time)=>{
    // Treat an incomplete prediction as a missed frame. A single invalid
    // point would otherwise propagate through the entire particle buffer.
    const detections=hands.filter(({landmarks:p})=>p?.length===21 &&
      p.every(q=>Number.isFinite(q?.x) && Number.isFinite(q.y) && Number.isFinite(q.z))
    ).slice(0,2).map(hand=>{
      const p=hand.landmarks;
      const x=(p[0].x+p[5].x+p[17].x)/3, y=(p[0].y+p[5].y+p[17].y)/3;
      const span=(i,j)=>Math.hypot((p[i].x-p[j].x)*aspect,p[i].y-p[j].y);
      return {hand,x,y,span,size:.7*span(0,9)+.45*span(5,17)};
    });
    // A close-up can produce another detection on the same palm or a
    // smaller one on its fingers. Suppress it before assigning an identity.
    // Once both hands are established, let them cross and overlap freely.
    const both=slots.every(s=>s && !s.absent && time-s.time<300 && s.time-s.firstSeen>=80);
    if(detections.length===2 && !both){
      const [a,b]=detections;
      const scale=Math.max(a.size,b.size);
      const gap=Math.hypot((a.x-b.x)*aspect,a.y-b.y);
      const [u,v]=[a.hand.landmarks[0],b.hand.landmarks[0]];
      const wrist=Math.hypot((u.x-v.x)*aspect,u.y-v.y);
      const nested=Math.min(a.size,b.size)<.54*scale && gap<.8*scale &&
        a.hand.handedness===b.hand.handedness;
      if(nested || (gap<.36*scale && wrist<.45*scale)){
        // When the sizes are nearly equal, follow the same palm instead
        // of switching between two estimates as their order changes.
        const last=slots.find(s=>s && !s.absent && time-s.time<300);
        const distance=d=>Math.hypot((d.x-last.x)*aspect,d.y-last.y);
        const similar=Math.min(a.size,b.size)>.86*scale;
        const useSecond=similar ? last && distance(b)<distance(a) : b.size>a.size;
        detections.splice(useSecond?0:1,1);
      }
    }
    // A slow inference frame is different from a frame reporting no hand.
    // Keep identity only across a continuous, nearby same-side observation.
    const expired=(slot,d)=>{
      if(!slot || time<=slot.time || time-slot.time>1500) return true;
      if(time-slot.time<=650) return false;
      return slot.absent || !slot.side || slot.side!==d.hand.handedness ||
        Math.hypot((slot.x-d.x)*aspect,slot.y-d.y)>.30;
    };
    const cost=(slot,d)=>{
      if(!d) return 0;
      if(expired(slot,d)) return .76;
      const dt=Math.min(95,time-slot.time);
      const distance=Math.hypot((slot.x+slot.vx*dt-d.x)*aspect,slot.y+slot.vy*dt-d.y);
      const mismatch=slot.side && d.hand.handedness && slot.side!==d.hand.handedness &&
        (d.hand.confidence??1)>.73;
      return distance+(mismatch ? .24 : 0)+(slot.absent?.06:0);
    };
    const [a,b]=detections;
    const swap=cost(slots[0],b)+cost(slots[1],a)<cost(slots[0],a)+cost(slots[1],b);
    return (swap?[b,a]:[a,b]).map((d,i)=>{
      if(!d){if(slots[i]) slots[i].absent=true;return null}
      const {x,y,hand,span,size}=d;
      const old=slots[i], dt=old?time-old.time:Infinity;
      const fresh=expired(old,d);
      const firstSeen=fresh || old.absent ? time : old.firstSeen;
      // Knuckles alone give unreliable handedness. A label flip while a fist
      // is closed must not turn the hand inside out or discard its charge.
      const change=!fresh && old.name!=='fist' && (hand.confidence??1)>.73 &&
        hand.handedness && old.side!==hand.handedness;
      const switches=change?old.switches+1:0;
      const side=fresh || !old.side || switches>=4 ? hand.handedness : old.side;
      const vx=fresh?0:.38*old.vx+.62*(x-old.x)/dt;
      const vy=fresh?0:.38*old.vy+.62*(y-old.y)/dt;
      const data=Hand.camera(hand.landmarks,aspect,hand.world,side,fresh?null:old.name);
      const p=hand.landmarks;
      // When spread fingertips leave the picture, their estimated curl can
      // jump. Bridge a short gap only while the thumb is still stretched
      // away from the palm. The edge of the frame cannot start a vortex.
      const lastSpread=data.spread?time:fresh?-Infinity:old.lastSpread;
      if(!data.spread && !fresh && !old.absent && time-lastSpread<500 && data.grip<.24){
        const nearEdge=[4,8,12,16,20].some(i=>Math.min(p[i].x,p[i].y,1-p[i].x,1-p[i].y)<.06);
        if(nearEdge && span(4,5)>.83*size && span(4,8)>.46*size){
          data.name='open';
          data.spread=true;
        }
      }
      // A sideways extended thumb is common while spreading the fingers.
      // A curled fist can also put the thumb above the folded fingertips.
      // Check that the tip clears the index knuckle before keeping it raised.
      let lastThumb=fresh?-Infinity:old.lastThumb;
      if(data.name==='fist'){
        const rise=(p[8].y+p[12].y+p[16].y+p[20].y)/4-p[4].y;
        const reach=span(4,9);
        if(data.thumb && rise<.34*reach){
          data.name='free';
          data.thumb=false;
        }else if(p[5].y-p[4].y<.32*size){
          data.thumb=false;
        }else if(data.thumb){
          lastThumb=time;
        }else if(!fresh && !old.absent && old.thumb && time-lastThumb<650 && rise>.64*reach && rise>.04){
          data.thumb=true;
        }
        if(data.rig && data.name==='fist' && (data.thumb || data.rig.thumb)){
          if(data.thumb) Hand.steadyThumb(data.rig,p,aspect);
          else data.rig.thumb=0;
          data.pose=Hand.articulate(data.rig);
        }
      }
      // Keep tracking the joints at camera speed. Wait for a steady reading
      // before switching effects, especially when entering a finger pose.
      const candidate=data.name;
      const since=fresh || old.candidate!==candidate ? time : old.since;
      const special=['pinch','horns','three'].includes(candidate);
      const stream=candidate==='point' || candidate==='pair';
      const settle=candidate==='free'?85:special?95:stream?105:24;
      // Opening a fist often uncurls the index and middle fingers first.
      // Do not start a stream or drain the charge on the way to an open
      // palm. Measure from the last fist so uncertain poses cannot latch it.
      const lastClosed=candidate==='fist'?time:fresh?-Infinity:old.lastClosed;
      const opening=!fresh && old.name==='fist' && candidate!=='open' && time-lastClosed<160;
      if(fresh && special){
        data.name='free';
      }else if(opening || (!fresh && candidate!==old.name && (special || dt<150) && time-since<settle)){
        data.name=old.name;
      }
      const edge=[0,4,8,12,16,20].some(j=>Math.min(p[j].x,p[j].y,1-p[j].x,1-p[j].y)<.018);
      const edgeSince=edge?(!fresh && !old.absent?old.edgeSince??time:time):null;
      slots[i]={x,y,time,firstSeen,side,switches,vx,vy,name:data.name,thumb:data.thumb,
        candidate,since,lastClosed,lastSpread,lastThumb,edgeSince};
      return {...data,side,fresh,time,landmarks:p,cropped:edge && time-edgeSince>350};
    });
  };
}

function createCamera(update, receive, monitor) {
  let session=null;
  const errors={
    NotAllowedError:'Camera access was denied. Allow the camera in site settings, then try again.',
    NotFoundError:'No camera found. Connect a camera and try again.',
    NotReadableError:'Camera unavailable. Close other apps using the camera and try again.',
    AbortError:'The camera was interrupted. Try again.',
    SecurityError:'Camera access is blocked by your browser settings.'
  };
  function stop(message) {
    const old=session;
    session=null;
    if (old) {
      clearTimeout(old.timer);
      cancelAnimationFrame(old.raf);
      if(old.frameId!=null) old.video.cancelVideoFrameCallback(old.frameId);
      old.worker?.terminate();
      old.stream?.getTracks().forEach(track=>track.stop());
      old.video.srcObject=null;
    }
    update('demo',message);
  }
  function start() {
    if(session) return;
    if(location.protocol==='file:' || !isSecureContext)
      return stop('Camera mode needs localhost or HTTPS. See README.md for local setup.');
    if(!navigator.mediaDevices?.getUserMedia)
      return stop('Camera access is unavailable in this browser. Try a recent browser on localhost.');
    if(!window.Worker || !window.createImageBitmap || !window.OffscreenCanvas)
      return stop('This browser cannot run the tracking worker. Try a recent desktop version of Chrome or Edge.');
    const job=session={video:monitor || document.createElement('video'),match:createMatcher()};
    const video=job.video;
    video.muted=true;
    video.playsInline=true;
    const fail=message=>{if(session===job) stop(message)};
    function watch(ms,message) {
      clearTimeout(job.timer);
      job.timer=setTimeout(()=>fail(message),ms);
    }
    function loadWorker(cpuOnly=false) {
      update('loading');
      try {
        job.worker=new Worker(cpuOnly?'./tracking-worker.js?cpu':'./tracking-worker.js');
      } catch {
        return fail('The browser blocked the local tracking worker. Check the site permissions.');
      }
      const worker=job.worker;
      watch(20000,'The hand tracker took too long to load. Check the local files and try again.');
      worker.onerror=()=>{
        if(job.worker===worker) fail('The tracking worker stopped. Check browser support and the local files.');
      };
      worker.onmessage=({data})=>{
        if(session!==job || job.worker!==worker) return;
        clearTimeout(job.timer);
        if(data.error) return fail(data.error);
        if(data.warming && !cpuOnly){
          update('warming');
          // Shader compilation can block the worker itself. Recover from
          // the main thread before the camera permission request.
          job.timer=setTimeout(()=>{
            if(session!==job || job.worker!==worker) return;
            worker.terminate();
            loadWorker(true);
          },15000);
          return;
        }
        if(data.ready) return open();
        job.busy=false;
        const delay=data.time==null?0:Math.max(0,performance.now()-data.time);
        receive(job.match(data.hands||[],data.aspect,data.time),delay);
        if(session!==job) return;
        watch(8000,'Camera frames stopped arriving. Reconnect your camera and try again.');
        // A detector running just over one camera interval used to miss
        // every other frame. Take a fresh sample if the last arrival is
        // still recent. Never buffer images or replay a backlog.
        const latest=job.latest;
        job.latest=null;
        if(latest && performance.now()-latest.time<16 && video.readyState>=2)
          sample(latest.time,latest.stamp);
      };
    }
    loadWorker();

    async function open(){
      update('permission');
      try {
        const stream=await navigator.mediaDevices.getUserMedia({
          audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:30}}
        });
        if(session!==job) {
          stream.getTracks().forEach(track=>track.stop());
          return;
        }
        job.stream=stream;
        stream.getVideoTracks()[0].onended=()=>fail('Camera disconnected. Reconnect and try again.');
        video.srcObject=stream;
        watch(10000,'Camera startup timed out. Try reconnecting the camera.');
        await video.play();
        if(session!==job) return;
        update('live');
        schedule();
      } catch(err) {
        fail(errors[err.name]||'Could not start the camera. Check its permissions and try again.');
      }
    }
    function schedule() {
      if(video.requestVideoFrameCallback) job.frameId=video.requestVideoFrameCallback(frame);
      else job.raf=requestAnimationFrame(frame);
    }
    function frame(time,metadata) {
      if(session!==job) return;
      schedule();
      const stamp=metadata?.mediaTime ?? video.currentTime;
      if(video.readyState<2 || job.last===stamp) return;
      if(job.busy){
        job.latest={time,stamp};
        return;
      }
      return sample(time,stamp);
    }
    async function sample(time,stamp) {
      job.last=stamp;
      job.busy=true;
      try {
        const image=await createImageBitmap(video);
        if(session!==job) return image.close();
        job.worker.postMessage({image,time},[image]);
      } catch {
        fail('Could not read the camera image. Try restarting the camera.');
      }
    }
  }
  return {start,stop,get active(){return !!session}};
}
