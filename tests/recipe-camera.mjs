import assert from 'node:assert/strict';
import {
  CAMERA_CONSTRAINTS,
  cameraStartErrorMessage,
  canvasToJpegFile,
  captureVideoFrame,
  isCameraSupported,
  startRecipeCamera,
  stopMediaStream
} from '../src/recipeCamera.js';

function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`ok  ${name}`))
    .catch((err) => {
      console.error(`not ok  ${name}`);
      throw err;
    });
}

function fakeTrack() {
  return {
    stopped: false,
    stop() { this.stopped = true; }
  };
}

function fakeStream(tracks) {
  return {
    getTracks() { return tracks; }
  };
}

await check('requests the rear camera without audio', () => {
  assert.deepEqual(CAMERA_CONSTRAINTS, {
    video: { facingMode: { ideal: 'environment' } },
    audio: false
  });
});

await check('detects camera support from mediaDevices.getUserMedia', () => {
  assert.equal(isCameraSupported({ mediaDevices: { getUserMedia() {} } }), true);
  assert.equal(isCameraSupported({ mediaDevices: {} }), false);
  assert.equal(isCameraSupported({}), false);
});

await check('opens the camera modal stream with the requested constraints', async () => {
  const tracks = [fakeTrack()];
  const stream = fakeStream(tracks);
  let received = null;
  const opened = await startRecipeCamera({
    async getUserMedia(constraints) {
      received = constraints;
      return stream;
    }
  });
  assert.equal(opened, stream);
  assert.deepEqual(received, CAMERA_CONSTRAINTS);
});

await check('maps unsupported, denied, and missing-camera failures to fallback copy', async () => {
  await assert.rejects(() => startRecipeCamera(null), /cannot open an in-app camera/i);
  await assert.rejects(
    () => startRecipeCamera({
      async getUserMedia() {
        const err = new Error('denied');
        err.name = 'NotAllowedError';
        throw err;
      }
    }),
    /permission was denied/i
  );
  assert.match(cameraStartErrorMessage({ name: 'NotFoundError' }), /No camera was found/);
});

await check('stops every media track on cancel or capture cleanup', () => {
  const tracks = [fakeTrack(), fakeTrack()];
  assert.equal(stopMediaStream(fakeStream(tracks)), 2);
  assert.equal(tracks.every((track) => track.stopped), true);
  assert.equal(stopMediaStream(null), 0);
});

await check('captures the current video frame onto a canvas', () => {
  const draws = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        drawImage(video, x, y, w, h) {
          draws.push({ video, x, y, w, h });
        }
      };
    }
  };
  const video = { videoWidth: 1920, videoHeight: 1080 };
  captureVideoFrame(video, canvas, { maxSide: 1400 });
  assert.equal(canvas.width, 1400);
  assert.equal(canvas.height, 788);
  assert.equal(draws.length, 1);
});

await check('rejects snap when the preview has no frame yet', () => {
  assert.throws(() => captureVideoFrame({ videoWidth: 0, videoHeight: 0 }, { getContext() { return {}; } }), /not ready/);
});

await check('exports a captured canvas as a JPEG file', async () => {
  const canvas = {
    toBlob(cb, type, quality) {
      assert.equal(type, 'image/jpeg');
      assert.equal(quality, 0.82);
      cb(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
    }
  };
  const file = await canvasToJpegFile(canvas, 'recipe-photo.jpg', 0.82);
  assert.equal(file.type, 'image/jpeg');
  if (file.name) assert.equal(file.name, 'recipe-photo.jpg');
});

console.log('All recipe camera tests passed.');
