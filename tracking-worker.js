'use strict';
// Classic worker so the MediaPipe loader can call importScripts for WASM.
let detector;
async function setup() {
  // Keep the JS API paired with the runtime in vendor/wasm.
  const {FilesetResolver,HandLandmarker}=await import('./vendor/vision_bundle-0.10.17.mjs');
  const local=path=>new URL(path,self.location.href).href;
  const files=await FilesetResolver.forVisionTasks(local('vendor/wasm'));
  detector=await HandLandmarker.createFromOptions(files,{
    baseOptions:{modelAssetPath:local('vendor/hand_landmarker.task'),delegate:'CPU'},
    runningMode:'VIDEO',numHands:2,
    minHandDetectionConfidence:.55,minHandPresenceConfidence:.52,minTrackingConfidence:.52
  });
  postMessage({ready:true});
}
self.onmessage=({data:{image,time}})=>{
  try {
    const result=detector.detectForVideo(image,time);
    const hands=result.landmarks.map((landmarks,i)=>({
      landmarks,world:result.worldLandmarks[i],
      handedness:result.handedness?.[i]?.[0]?.categoryName
    }));
    postMessage({hands,aspect:image.width/image.height,time});
  } catch {
    postMessage({error:'Tracking failed. Check the local model and try again.'});
  } finally {
    image.close();
  }
};
setup().catch(()=>postMessage({error:'Could not load local hand tracking. Check the model and MediaPipe files listed in README.md, then retry in a browser with OffscreenCanvas.'}));
