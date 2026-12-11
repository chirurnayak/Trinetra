export type CameraPermissionState = 'idle' | 'starting' | 'active' | 'denied' | 'unavailable' | 'error';

export function isCameraSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  );
}

export class CameraController {
  private stream: MediaStream | null = null;

  public get isActive(): boolean {
    return this.stream !== null;
  }

  public async start(videoElement: HTMLVideoElement | null): Promise<MediaStream> {
    if (!isCameraSupported()) {
      throw new Error('Camera access is not supported in this browser. You can upload an image instead.');
    }

    this.stop();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      this.stream = stream;
      if (videoElement) {
        videoElement.srcObject = stream;
        await videoElement.play().catch(() => {
          // Autoplay promise may reject in headless/test environments
        });
      }
      return stream;
    } catch (err) {
      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          throw new Error(
            'Camera permission was denied. Please allow camera access or upload an image file.',
          );
        }
        if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          throw new Error('No camera was detected on this device. You can upload an image instead.');
        }
      }
      throw new Error(
        err instanceof Error ? err.message : 'Unable to start device camera.',
      );
    }
  }

  public stop(videoElement?: HTMLVideoElement | null): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (videoElement) {
      videoElement.srcObject = null;
    }
  }

  public captureFrameBlob(videoElement: HTMLVideoElement | null): Promise<Blob> {
    if (!videoElement || !this.stream) {
      return Promise.reject(new Error('Camera is not active. Start the camera or upload an image.'));
    }

    const width = videoElement.videoWidth || 640;
    const height = videoElement.videoHeight || 480;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return Promise.reject(new Error('Unable to capture frame from camera canvas.'));
    }

    ctx.drawImage(videoElement, 0, 0, width, height);

    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to encode captured camera frame.'));
            return;
          }
          resolve(blob);
        },
        'image/jpeg',
        0.85,
      );
    });
  }
}
