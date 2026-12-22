# Interactive Particle

A WebGL 2 artwork you control with one or two hands. The camera starts only after you enable it. Video and hand landmarks stay on your device. No build step or package installation is required.

## Run locally

Open [the local page](http://localhost:8000/) in a WebGL 2 browser. If the server is stopped, run `python -m http.server 8000 --bind 127.0.0.1` in this folder and leave that terminal open. Ctrl+C stops it.

## Camera and sound

1. The reflective field starts immediately. Click **Enable camera** and grant video access when prompted. The app loads the local model before asking. Waiting for access, cancelling, denying access and an empty frame all leave the debris field visible.
2. Raise one or two well-lit hands with the wrists visible. Check that the fragments gather, movement mirrors you, and a slow turn from palm to profile to back keeps finger lengths stable. Try crossing your hands slowly and then removing just one.
3. Point for a fingertip vortex or raise the index and middle fingers for two crossing strands. Hold a fist for 2.5 seconds to fully charge the core inside three moving bands. A brief tap does nothing and a shorter hold gives a smaller burst. Open the hand to launch one expanding wave. Charge either or both palms independently. Point both index fingers to link their streams.
4. Remove your fist from view. The last pose should break apart without a release burst. A short gap is tolerated to avoid flicker. **Stop camera** closes the stream and returns to the field. Hiding the page also stops the camera.
5. Sound starts off. Use the speaker button for synthesized wind, low tones and metallic strikes. Check that charging raises the tone, releasing adds an impact, and muting or pausing fades the sound. No audio input is requested.

A local worker processes up to two hands per frame. The app uses predicted palm movement and handedness to keep each hand associated with its effects when the detection order changes. Complete overlap can still make identities ambiguous. Screen coordinates place the hand. World landmarks drive a fixed-length rig. The rig sets the targets for individual beveled metal fragments and a recessed, perforated surface between them. The palm frame, joint limits and finger spacing reduce distortion. The forearm is extrapolated. At a true profile, fingers naturally hide one another. Occluded joints and incorrect handedness predictions can still cause errors. The app does not reconstruct an individual hand scan.

Larger fragments have velocity, drag, gravity and floor impacts. Both hands act on one field. Each has its own color, orbit speed, fingertip effects, release position and audio pan. WebGL 2 transform feedback retains each grain's position and velocity. Damped springs draw them into the pose and tilted bands. Opening a charged palm launches them into free flight before they return. The finer lines trace the flow. Depth blur, radial streaks and approximate reflections finish the scene. These effects and the sound are original approximations of the reference.

## Offline preview and tests

Open `index.html` directly for the field, or use **How to interact / Preview gestures** for the [manual preview](http://localhost:8000/?preview#demo). The preview explicitly enables the simulated hand. Use 1 to 4 for Open, Fist, Point and Two. Move the pointer to rotate, hold Space or the scene to gather, and release to scatter. Press R to replay formation. Space activates a focused button and Escape returns focus to the scene.

For the [two-hand preview](http://localhost:8000/?dual#demo), use 1 to 4 for the left hand and Shift plus 1 to 4 for the right. Try 3 and Shift + 3 together. Use 2 or Shift + 2 to gather, then 1 or Shift + 1 to release. Enabling the camera exits preview mode.

In fullscreen on a desktop, controls fade after a short pause. Move the pointer or press Tab to show them.

Try Metal surface at 0% and 100%, density, swirl speed, burst strength and pause. Reduced motion slows the field, skips the rise and softens bursts. Slower devices may draw fewer particles.

Run `node --test test.mjs` for unit tests including both handedness labels, profile and back views, finger lengths, identity through crossings, independent bursts, tracking loss, and debris settling.

### Local tracking files

- The worker uses `vendor/vision_bundle-0.10.17.mjs` and the matching SIMD and non-SIMD JS/WASM pairs in `vendor/wasm/`. The runtime and JavaScript come from the same `@mediapipe/tasks-vision` package. Update all five files together when changing versions.
- `vendor/hand_landmarker.task` is the MediaPipe Hand Landmarker model. Its SHA-256 matches the expected model digest `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.
- The supplied 0.10.21 bundle remains at `vendor/vision_bundle.mjs`. It passed synthetic video checks with the 0.10.17 runtime. No matching 0.10.21 runtime was found locally, so the app uses the complete 0.10.17 set.

### Browser check without webcam access

With an existing Playwright Core and its Chromium browser, run `node check-camera.mjs`. If Playwright Core is outside this project, set `PW_CORE` to its absolute package directory first. The check serves files in memory and sends drawn hands through a canvas video stream to the actual worker. It checks simultaneous detections, one hand leaving, both pointing, gesture labels, release burst, tracking loss, camera stop, synthesized audio output and the absence of a sound toggle, demo controls and missing-model behavior. It does not test physical hardware, browser permission prompts or the loopback server.

Use `--motion` for normal animation timing. The default uses reduced motion. Use `--nosimd` to exercise the non-SIMD runtime files or `--supplied` to test the preserved bundle. These switches only affect the test browser.

## Hosting

Deploy the repository root as a static site over HTTPS. Keep the model and both WebAssembly variants at their original paths. See [third-party notices](THIRD-PARTY.txt) for the tracking components.
