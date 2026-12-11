import type { GeoCoordinates } from '../../types/emergency';

export async function getCurrentGeoCoordinates(timeoutMs = 7000): Promise<GeoCoordinates | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return null;
  }

  return new Promise<GeoCoordinates | null>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_meters: position.coords.accuracy ?? null,
        });
      },
      () => {
        resolve(null);
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 10000,
      },
    );
  });
}

export function watchLiveGeoCoordinates(
  onFix: (coords: GeoCoordinates) => void,
  onError?: (reason: string) => void,
): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onError?.('Device geolocation is not supported in this browser.');
    return () => undefined;
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      onFix({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy_meters: position.coords.accuracy ?? null,
      });
    },
    (err) => {
      onError?.(err.message || 'Unable to track live GPS position.');
    },
    {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 4000,
    },
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}
