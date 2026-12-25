// In-app recipe camera helpers: open the rear camera, capture a frame, stop tracks.

export const CAMERA_CONSTRAINTS = {
  video: { facingMode: { ideal: 'environment' } },
  audio: false
};

export function isCameraSupported(nav = typeof navigator === 'undefined' ? null : navigator) {
  return Boolean(nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function');
}

export function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== 'function') return 0;
  const tracks = stream.getTracks() || [];
  tracks.forEach((track) => {
    if (track && typeof track.stop === 'function') track.stop();
  });
  return tracks.length;
}

export function cameraStartErrorMessage(err) {
  const name = err && err.name ? String(err.name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Use the device camera or upload a photo instead.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found on this device. Upload a photo instead.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is busy or unavailable. Use the device camera or upload a photo instead.';
  }
  if (name === 'SecurityError') {
    return 'The camera can only open on a secure connection. Use the device camera or upload a photo instead.';
  }
  return 'Could not open the in-app camera. Use the device camera or upload a photo instead.';
}

export async function startRecipeCamera(mediaDevices = (typeof navigator !== 'undefined' ? navigator.mediaDevices : null)) {
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    const err = new Error('This browser cannot open an in-app camera. Use the device camera or upload a photo instead.');
    err.code = 'CAMERA_UNSUPPORTED';
    throw err;
  }
  try {
    return await mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
  } catch (cause) {
    const err = new Error(cameraStartErrorMessage(cause));
    err.code = cause && (cause.name === 'NotAllowedError' || cause.name === 'PermissionDeniedError')
      ? 'CAMERA_DENIED'
      : 'CAMERA_FAILED';
    err.cause = cause;
    throw err;
  }
}

export function captureVideoFrame(video, canvas, { maxSide = 1400, quality = 0.82 } = {}) {
  if (!video) throw new Error('The camera preview is not ready yet.');
  const width = Number(video.videoWidth) || 0;
  const height = Number(video.videoHeight) || 0;
  if (!width || !height) {
    throw new Error('The camera preview is not ready yet. Try Snap Photo again.');
  }
  const target = canvas || (typeof document !== 'undefined' ? document.createElement('canvas') : null);
  if (!target) throw new Error('Could not capture that photo.');
  const longest = Math.max(width, height);
  const scale = longest > maxSide ? maxSide / longest : 1;
  target.width = Math.max(1, Math.round(width * scale));
  target.height = Math.max(1, Math.round(height * scale));
  const ctx = target.getContext && target.getContext('2d');
  if (!ctx) throw new Error('Could not capture that photo.');
  ctx.drawImage(video, 0, 0, target.width, target.height);
  return target;
}

export function canvasToJpegFile(canvas, filename = 'recipe-photo.jpg', quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      reject(new Error('Could not capture that photo.'));
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not capture that photo.'));
        return;
      }
      const file = typeof File === 'function'
        ? new File([blob], filename, { type: 'image/jpeg' })
        : blob;
      resolve(file);
    }, 'image/jpeg', quality);
  });
}
