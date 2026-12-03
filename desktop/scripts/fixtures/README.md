# Build test pictures (not shipped in the installer)

- `face-exif.jpg` — portrait of astronaut Eileen Collins (NASA, public domain; the scikit-image "astronaut" sample),
  400×400, with a small EXIF block (Make "LumoraTest", Model "HEIC Check") added for the HEIC test.
  Used by the app's self-test to check face detection (both detectors) and as the source of the HEIC samples.
- `*.heic` — made by the build from `face-exif.jpg` (Ubuntu: `heif-enc`; Mac: `sips`). The self-test opens each one
  and checks size, colours, camera details and orientation.
