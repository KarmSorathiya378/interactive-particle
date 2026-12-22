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
    minHandDetectionConfidence:.55,minHandPresenceConfidence:.52,minTrackingConfidence:.52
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
    let result;
    try {
      result=detector.detectForVideo(image,time);
    } catch(error) {
      if(delegate!=='GPU') throw error;
      // The camera allows one frame in flight. Retry this same bitmap once
      // on the CPU without opening another stream or losing the user's pose.
      await useCPU();
      result=detector.detectForVideo(image,time);
    }
    const hands=result.landmarks.map((landmarks,i)=>({
      landmarks,world:result.worldLandmarks[i],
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
