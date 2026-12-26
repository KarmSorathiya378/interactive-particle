# Interactive Particle

A WebGL 2 artwork you control with one or two hands. The camera starts only after you enable it. Video and hand landmarks stay on your device. No build step or package installation is required.

## Run locally

Open [the local page](http://127.0.0.1:8000/) in a WebGL 2 browser with graphics acceleration enabled. If the server is stopped, run `python -m http.server 8000 --bind 127.0.0.1` in this folder and leave that terminal open. Ctrl+C stops it.

The optional local `Preview` folder holds 1080p60 videos with stereo sound. `Hand-Tracking-Comparison-1080p60.mp4` compares the previous and updated trackers on the same recording. `Hand-Tracking-Replay-1080p60.mp4` shows the earlier replay with the source hand in the corner. `Particle-Hand-1080p60.mp4` shows the choreography and the three additional shapes without controls. The app runs independently of the clips. Git and Vercel exclude this folder.

## Play

The scene starts with loose filings above a reflective floor. Choose **Play sequence** to see the choreography from the recording, **Try gestures** to take control with a pointer or keyboard, or **Enable camera** for local tracking. Sound starts with a click, tap or key press. The settings button adjusts hand size, density, metal coverage, swirl speed and burst strength. It also pauses the scene and sound.

**Hand size** starts at 112% of the original scale. Use the slider to choose 80–140% in camera or preview mode. The setting changes the particle hand without changing how the camera interprets your gestures.

The [automatic preview](http://127.0.0.1:8000/?sequence#demo) loops every 24.5 seconds. It uses the same simulation as the camera. It moves from pointing to two fingers, charges a fist and releases at about 7.1 seconds, then gives a thumbs-up and releases at about 12.3 seconds. At 18.4 seconds the hand starts flowing into a vortex. The metal falls back to the floor as the hand leaves. Selecting any pose interrupts the sequence.

### Gestures

Keep the wrist and fingertips in the picture. Turn your palm to tilt the flow or move it to carry the particles across the screen. The controls work independently for both hands.

| Key | Pose | Effect |
| --- | --- | --- |
| 1 | Relaxed open palm | Gather metal into a hand. Opening a charged fist launches one wave. |
| 2 | Fist | Hold for 2.5 seconds to reach white heat. A shorter hold produces a smaller burst. |
| 3 | Index finger up | Steer the fingertip stream. Point with both hands to connect them. |
| 4 | Index and middle fingers up | Weave strands between the fingertips. |
| 5 | Spread all five fingers for a second | Dissolve the hand into a tilted vortex. Relax to recover the hand. |
| 6 | Touch index finger to thumb, other fingers up | Hold a ringed blue planet at the pinch. |
| 7 | Index, middle and ring fingers up | Weave a copper trefoil knot. |
| 8 | Index and little fingers up | Trace a violet infinity loop. |
| 9 | Thumbs-up | Charge with the thumb extended. Open the palm to release. |

The separate **Open** and **Vortex** preview buttons let you hold either state. In camera mode, a wide spread triggers the vortex after a sustained hold. Brief recognition gaps and momentary gestures are filtered. A hand leaving the frame settles without releasing a stored charge.

### Camera and privacy

Use localhost or HTTPS. The page loads the local model before requesting video. On a hardware-accelerated browser, it runs a blank frame through the GPU to prepare the tracker. This can take several seconds the first time. **Cancel** stops setup. The tracker falls back to the CPU if GPU tracking is unavailable or fails. No audio input is requested. **Stop camera** and hiding the page end the stream. If permission is denied or a model file is missing, the idle field and manual preview stay available.

Use the **eye button** while tracking to see a mirrored preview. It starts hidden and uses the existing stream. White lines show the detected joints and gold dots mark the five fingertips. If the dots jump or disappear, move back until your wrist and fingertips fit inside the picture. For a thumbs-up, keep your thumb above your curled fingers. A sideways thumb lets you change poses without starting a charge.

A MediaPipe worker processes up to two hands, with one video frame in flight. If tracking falls behind, it samples the newest image and drops older frames. After repeated misses it tries a rotated view to find hands entering sideways. High-refresh displays can skip redraws when the tracker needs more processing time.

The app combines the visible finger positions with the estimated 3D joints. It follows each finger separately, preserving bone lengths and the contact between thumb and index finger during a pinch. The planet, knot and infinity effects require a steady gesture for about a tenth of a second. A brief partial gesture while opening a fist preserves the charge. The app estimates the forearm. Complete overlap, cropped fingers and a true side view can still hide features or confuse tracking.

### Without a camera

Opening `index.html` directly works for the field and manual controls. In [manual preview](http://127.0.0.1:8000/?preview#demo), move the pointer to rotate, hold Space or press the scene to charge, and release to scatter. Press R to replay formation. Space activates a focused button. Escape returns focus to the scene.

In the [two-hand preview](http://127.0.0.1:8000/?dual#demo), use keys 1–9 for the left and Shift with 1–9 for the right. Try 3 and Shift+3 together. In desktop fullscreen the controls fade while idle. Move the pointer or press Tab to bring them back.

### Rendering and sound

WebGL 2 transform feedback stores positions and velocities in two alternating buffers. The articulated atlas, recessed shell, individual beveled plates, larger colliding debris and fine streams share one depth buffer. The renderer supports 216,000 simulated particles and a separate pass for fine filings. It lowers the workload under sustained frame pressure. Reduced motion slows the field, skips the rise, softens bursts and suppresses electrical arcs.

Web Audio generates the wind, rising harmonics, metallic impacts and stereo chimes. All effects are procedural approximations. The application contains no video frames or sampled audio from the recording.

## Verification

Run `node --test test.mjs` for pose geometry, mirrored tracking, charge timing, tracking loss, hand identity, new gestures, replay, and debris tests.

### Local tracking files

- The worker uses `vendor/vision_bundle-0.10.17.mjs` and the matching SIMD and non-SIMD JS/WASM pairs in `vendor/wasm/`. The runtime and JavaScript come from the same `@mediapipe/tasks-vision` package. Update all five files together when changing versions.
- `vendor/hand_landmarker.task` is the MediaPipe Hand Landmarker model. Its SHA-256 matches the expected model digest `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.
- The supplied 0.10.21 bundle remains at `vendor/vision_bundle.mjs`. It passed synthetic video checks with the 0.10.17 runtime. No matching 0.10.21 runtime was found locally, so the app uses the complete 0.10.17 set.

### Browser check without webcam access

With Playwright Core and its Chromium browser installed, run `node check-camera.mjs`. Set `PW_CORE` to the absolute package directory if needed. Optionally set `BROWSER_EXE` to a Chromium-based browser executable. The check supplies drawn hands via a canvas video stream to the actual worker. It covers one and two hands, the new formations, bursts, tracking loss, stopping the camera, synthesized audio, preview shortcuts and missing-model recovery.

Use `node check-camera.mjs --gpu --motion --profile` to measure intervals between submitted 1920×1080 frames and worker throughput with a simulated 640×480 feed targeting 30 fps. The default check uses software rendering, reduced motion and a 12 fps feed. `--nosimd` selects the non-SIMD runtime and `--supplied` exercises the preserved bundle. Camera latency, real lighting and physical device behavior need a live test.

## Hosting

Deploy the repository root as a static site over HTTPS. Keep the model and both WebAssembly variants at their original paths. See [third-party notices](THIRD-PARTY.txt) for the tracking components.
