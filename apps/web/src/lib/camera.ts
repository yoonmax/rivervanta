/** MediaDevices helpers with explicit, user-readable error states. */

export type CameraErrorKind =
  | 'insecure-context'
  | 'unsupported'
  | 'permission-denied'
  | 'not-found'
  | 'in-use'
  | 'overconstrained'
  | 'unknown';

export class CameraError extends Error {
  constructor(
    readonly kind: CameraErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'CameraError';
  }
}

export const CAMERA_ERROR_COPY: Record<CameraErrorKind, { title: string; body: string }> = {
  'insecure-context': {
    title: 'Secure connection required',
    body: 'Browsers only expose the camera on HTTPS or localhost. Open RiverVanta over HTTPS.',
  },
  unsupported: {
    title: 'Camera API unavailable',
    body: 'This browser does not support camera capture. Try current Safari, Chrome, Edge or Firefox.',
  },
  'permission-denied': {
    title: 'Camera permission denied',
    body: 'Allow camera access for this site in your browser settings, then try again. On iPhone: Settings › Safari › Camera.',
  },
  'not-found': {
    title: 'No camera found',
    body: 'No video input device is available on this device.',
  },
  'in-use': {
    title: 'Camera is busy',
    body: 'Another app or tab is using the camera. Close it and try again.',
  },
  overconstrained: {
    title: 'Camera mode unavailable',
    body: 'The selected camera cannot provide the requested resolution. Choose another camera or resolution.',
  },
  unknown: {
    title: 'Camera could not start',
    body: 'An unexpected error occurred while starting the camera.',
  },
};

export function mapCameraError(err: unknown): CameraError {
  if (err instanceof CameraError) return err;
  const name = (err as { name?: string })?.name ?? '';
  const message = (err as { message?: string })?.message ?? String(err);
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return new CameraError('permission-denied', message);
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return new CameraError('not-found', message);
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return new CameraError('in-use', message);
    case 'OverconstrainedError':
      return new CameraError('overconstrained', message);
    case 'SecurityError':
      return new CameraError('insecure-context', message);
    default:
      return new CameraError('unknown', message);
  }
}

export interface CameraRequest {
  readonly deviceId: string | null;
  readonly facingMode: 'environment' | 'user';
  readonly resolution: '720p' | '1080p';
}

export async function startCamera(req: CameraRequest): Promise<MediaStream> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw new CameraError('insecure-context', 'Insecure context');
  }
  if (!navigator.mediaDevices?.getUserMedia)
    throw new CameraError('unsupported', 'getUserMedia missing');
  const [w, h] = req.resolution === '1080p' ? [1920, 1080] : [1280, 720];
  const video: MediaTrackConstraints = {
    width: { ideal: w },
    height: { ideal: h },
    frameRate: { ideal: 30, max: 30 },
    ...(req.deviceId
      ? { deviceId: { exact: req.deviceId } }
      : { facingMode: { ideal: req.facingMode } }),
  };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: false });
  } catch (err) {
    const mapped = mapCameraError(err);
    // A stale deviceId is common after OS updates; retry once with facingMode only.
    if (req.deviceId && (mapped.kind === 'overconstrained' || mapped.kind === 'not-found')) {
      return startCamera({ ...req, deviceId: null });
    }
    throw mapped;
  }
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => {
    t.stop();
  });
}

export async function listCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'videoinput');
}

export async function cameraPermissionState(): Promise<PermissionState | 'unknown'> {
  try {
    const status = await navigator.permissions?.query({ name: 'camera' as PermissionName });
    return status?.state ?? 'unknown';
  } catch {
    return 'unknown';
  }
}
