'use strict';
// The tracker owns its own WebGL context. Keep image processing independent
// of the particle framebuffer and avoid GPU inference on a software driver.
function acceleratedCanvas(){
  try {
    const canvas=new OffscreenCanvas(1,1);
    const gl=canvas.getContext('webgl2',{
      failIfMajorPerformanceCaveat:true,powerPreference:'high-performance',antialias:false
    });
    if(!gl) return null;
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    if(debug && /swiftshader|llvmpipe|software rasterizer|basic render driver/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))){
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }
    return canvas;
  } catch {return null}
}
let detector, delegate, createDetector;
// A hand entering sideways can evade the palm detector. After misses, try
// a rotated view on an incoming frame, never a second inference on the
// same frame. Keep the successful view while tracking remains stable.
let misses=0,rotation=0,lastDrop=-Infinity,view;
function rotated(image,angle){
  const w=image.width,h=image.height,c=Math.cos(angle),s=Math.sin(angle);
  const side=Math.min(768,Math.ceil(Math.hypot(w,h)));
  const scale=side/Math.hypot(w,h);
  if(!view || view.canvas.width!==side)
    view=new OffscreenCanvas(side,side).getContext('2d',{alpha:false});
  if(!view) return null;
  const ctx=view;
  ctx.resetTransform();
  ctx.fillStyle='#282828';
  ctx.fillRect(0,0,side,side);
  ctx.setTransform(c*scale,s*scale,-s*scale,c*scale,side/2,side/2);
  ctx.drawImage(image,-w/2,-h/2);
  return {image:ctx.canvas,restore(result){
    for(const points of result.landmarks) for(const p of points){
      const x=(p.x-.5)*side/scale,y=(p.y-.5)*side/scale;
      p.x=.5+(x*c+y*s)/w;
      p.y=.5+(y*c-x*s)/h;
      p.z*=side/(w*scale);
    }
    for(const points of result.worldLandmarks) for(const p of points){
      const {x,y}=p;
      p.x=x*c+y*s;
      p.y=y*c-x*s;
    }
  }};
}
async function useCPU(){
  delegate='CPU';
  try {detector?.close()} catch { /* A lost WebGL context may already be gone. */ }
  detector=await createDetector();
}
async function setup() {
  // Keep the JS API paired with the runtime in vendor/wasm.
  const {FilesetResolver,HandLandmarker}=await import('./vendor/vision_bundle-0.10.17.mjs');
  const local=path=>new URL(path,self.location.href).href;
  const files=await FilesetResolver.forVisionTasks(local('vendor/wasm'));
  createDetector=canvas=>HandLandmarker.createFromOptions(files,{
    canvas,
    baseOptions:{modelAssetPath:local('vendor/hand_landmarker.task'),delegate},
    runningMode:'VIDEO',numHands:2,
    minHandDetectionConfidence:.50,minHandPresenceConfidence:.44,minTrackingConfidence:.52
  });
  const canvas=self.location.search==='?cpu'?null:acceleratedCanvas();
  if(canvas){
    delegate='GPU';
    try {
      detector=await createDetector(canvas);
      // First use compiles the inference shaders. Exercise the detector
      // with a blank frame before asking for camera access.
      postMessage({warming:true});
      const blank=new OffscreenCanvas(192,192);
      blank.getContext('2d').fillRect(0,0,192,192);
      detector.detectForVideo(blank,0);
    } catch {await useCPU()}
  }else await useCPU();
  postMessage({ready:true,delegate});
}
self.onmessage=async ({data:{image,time}})=>{
  try {
    const angle=rotation || (misses%6===2?Math.PI*2/3:misses%6===5?-Math.PI*2/3:0);
    const alternate=angle?rotated(image,angle):null;
    const input=alternate?.image || image;
    let result;
    try {
      result=detector.detectForVideo(input,time);
    } catch(error) {
      if(delegate!=='GPU') throw error;
      // The camera allows one frame in flight. Retry this same bitmap once
      // on the CPU without opening another stream or losing the user's pose.
      await useCPU();
      result=detector.detectForVideo(input,time);
    }
    if(alternate) alternate.restore(result);
    if(result.landmarks.length){
      rotation=alternate?angle:0;
      misses=0;
    }else if(rotation){
      // A poor angle can alternate between a partial hand and no hand,
      // never missing twice in a row. Retry the native view in both cases.
      if(++misses>=2 || time-lastDrop<500){
        misses=rotation=0;
        lastDrop=-Infinity;
      }else lastDrop=time;
    }else misses++;
    const hands=result.landmarks.map((landmarks,i)=>({
      landmarks,world:result.worldLandmarks[i],
      confidence:result.handedness?.[i]?.[0]?.score,
      handedness:result.handedness?.[i]?.[0]?.categoryName
    }));
    postMessage({hands,aspect:image.width/image.height,time,delegate});
  } catch {
    postMessage({error:'Tracking failed. Check the local model and try again.'});
  } finally {
    image.close();
  }
};
setup().catch(()=>postMessage({error:'Could not load local hand tracking. Check the model and MediaPipe files listed in README.md, then retry in a browser with OffscreenCanvas.'}));
