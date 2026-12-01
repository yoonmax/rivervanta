import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_ERROR_COPY, CameraError, mapCameraError, startCamera } from './camera';

describe('camera error handling', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['NotFoundError', 'not-found'],
    ['NotReadableError', 'in-use'],
    ['OverconstrainedError', 'overconstrained'],
    ['SecurityError', 'insecure-context'],
    ['WeirdError', 'unknown'],
  ])('maps %s to %s with user-facing copy', (name, kind) => {
    const e = mapCameraError(Object.assign(new Error('x'), { name }));
    expect(e.kind).toBe(kind);
    expect(CAMERA_ERROR_COPY[e.kind].title.length).toBeGreaterThan(5);
  });

  it('refuses to start outside a secure context', async () => {
    vi.stubGlobal('isSecureContext', false);
    await expect(
      startCamera({ deviceId: null, facingMode: 'environment', resolution: '720p' }),
    ).rejects.toMatchObject({ kind: 'insecure-context' });
  });

  it('retries without a stale deviceId', async () => {
    vi.stubGlobal('isSecureContext', true);
    const stream = { getTracks: () => [] } as unknown as MediaStream;
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('gone'), { name: 'OverconstrainedError' }))
      .mockResolvedValueOnce(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    await expect(
      startCamera({ deviceId: 'old', facingMode: 'environment', resolution: '1080p' }),
    ).resolves.toBe(stream);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia.mock.calls[1]![0].video.facingMode).toEqual({ ideal: 'environment' });
    expect(new CameraError('unknown', 'm')).toBeInstanceOf(Error);
  });
});
