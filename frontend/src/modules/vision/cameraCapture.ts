export type CameraPermissionState =
  | 'idle'
  | 'starting'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'error';

export function isCameraSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  );
}

export interface CaptureFrameOptions {
  maxDimension?: number;
  quality?: number;
}

export class CameraController {
  private stream: MediaStream | null = null;
  private startPromise: Promise<MediaStream> | null = null;

  public get isActive(): boolean {
    if (!this.stream) return false;
    return this.stream.getVideoTracks().some((t) => t.readyState === 'live');
  }

  public async attachToVideo(videoElement: HTMLVideoElement | null): Promise<void> {
    if (!videoElement || !this.stream) return;
    if (videoElement.srcObject !== this.stream) {
      videoElement.srcObject = this.stream;
    }
    await videoElement.play().catch(() => {
      // Autoplay promise may reject in headless/test environments
    });
  }

  public async start(videoElement: HTMLVideoElement | null): Promise<MediaStream> {
    if (!isCameraSupported()) {
      throw new Error('Camera access is not supported in this browser. You can upload an image instead.');
    }

    // Reuse existing live stream when switching between vision modes to avoid unnecessary restarts
    if (this.isActive && this.stream) {
      await this.attachToVideo(videoElement);
      return this.stream;
    }

    if (this.startPromise) {
      const existing = await this.startPromise;
      await this.attachToVideo(videoElement);
      return existing;
    }

    this.startPromise = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 960 },
            height: { ideal: 540 },
          },
          audio: false,
        });

        this.stream = stream;
        await this.attachToVideo(videoElement);
        return stream;
      } catch (err) {
        if (err instanceof DOMException) {
          if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
            throw new Error(
              'Camera permission required. Please allow camera access in your browser settings or upload an image file.',
            );
          }
          if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
            throw new Error('No camera was detected on this device. You can upload an image instead.');
          }
        }
        throw new Error(err instanceof Error ? err.message : 'Unable to start device camera.');
      } finally {
        this.startPromise = null;
      }
    })();

    return this.startPromise;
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

  public captureFrameBlob(
    videoElement: HTMLVideoElement | null,
    options: CaptureFrameOptions = {},
  ): Promise<Blob> {
    if (!videoElement || !this.isActive) {
      return Promise.reject(new Error('Camera is not active. Start the camera or upload an image.'));
    }

    const { maxDimension = 640, quality = 0.72 } = options;
    const rawW = videoElement.videoWidth || 640;
    const rawH = videoElement.videoHeight || 480;
    const scale = Math.min(1, maxDimension / Math.max(rawW, rawH));
    const width = Math.max(1, Math.round(rawW * scale));
    const height = Math.max(1, Math.round(rawH * scale));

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
        quality,
      );
    });
  }
}

let sharedCameraController: CameraController | null = null;

export function getSharedCameraController(): CameraController {
  if (!sharedCameraController) {
    sharedCameraController = new CameraController();
  }
  return sharedCameraController;
}
