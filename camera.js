'use strict';

// Detector order can change on every frame. Match both possibilities as a
// pair so a confident match cannot leave the other hand in the wrong slot.
function createMatcher(){
  const slots=[null,null];
  return (hands,aspect,time)=>{
    const detections=hands.slice(0,2).map(hand=>{
      const p=hand.landmarks;
      const x=(p[0].x+p[5].x+p[17].x)/3, y=(p[0].y+p[5].y+p[17].y)/3;
      return {hand,x,y};
    });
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
      const mismatch=slot.side && d.hand.handedness && slot.side!==d.hand.handedness;
      return distance+(mismatch ? .24 : 0);
    };
    const [a,b]=detections;
    const swap=cost(slots[0],b)+cost(slots[1],a)<cost(slots[0],a)+cost(slots[1],b);
    return (swap?[b,a]:[a,b]).map((d,i)=>{
      if(!d){if(slots[i]) slots[i].absent=true;return null}
      const {x,y,hand}=d;
      const old=slots[i], dt=old?time-old.time:Infinity;
      const fresh=expired(old,d);
      const change=!fresh && hand.handedness && old.side!==hand.handedness;
      const switches=change?old.switches+1:0;
      const side=fresh || !old.side || switches>=4 ? hand.handedness : old.side;
      const vx=fresh?0:.38*old.vx+.62*(x-old.x)/dt;
      const vy=fresh?0:.38*old.vy+.62*(y-old.y)/dt;
      slots[i]={x,y,time,side,switches,vx,vy};
      const data=Hand.camera(hand.landmarks,aspect,hand.world,side);
      return {...data,side,fresh,time};
    });
  };
}

function createCamera(update, receive) {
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
    const job=session={video:document.createElement('video'),match:createMatcher()};
    const video=job.video;
    video.muted=true;
    video.playsInline=true;
    const fail=message=>{if(session===job) stop(message)};
    function watch(ms,message) {
      clearTimeout(job.timer);
      job.timer=setTimeout(()=>fail(message),ms);
    }
    update('loading');
    try {
      job.worker=new Worker('./tracking-worker.js');
    } catch {
      return fail('The browser blocked the local tracking worker. Check the site permissions.');
    }
    watch(20000,'The hand tracker took too long to load. Check the local files and try again.');
    job.worker.onerror=()=>fail('The tracking worker stopped. Check browser support and the local files.');
    job.worker.onmessage=({data})=>{
      if(session!==job) return;
      clearTimeout(job.timer);
      if(data.error) return fail(data.error);
      if(data.ready) return open();
      job.busy=false;
      receive(job.match(data.hands||[],data.aspect,data.time));
      watch(8000,'Camera frames stopped arriving. Reconnect your camera and try again.');
    };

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
    async function frame(time,metadata) {
      if(session!==job) return;
      schedule();
      const stamp=metadata?.mediaTime ?? video.currentTime;
      if(job.busy || video.readyState<2 || job.last===stamp) return;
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
