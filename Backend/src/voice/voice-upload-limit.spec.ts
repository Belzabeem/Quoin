import { PayloadTooLargeException } from '@nestjs/common';
import {
  MAX_AUDIO_UPLOAD_BYTES,
  audioUploadLimits,
} from './dto/upload-audio.dto';

describe('audio upload limits', () => {
  const check = (length: number) => {
    const callback = jest.fn();
    audioUploadLimits.fileFilter(
      { headers: { 'content-length': String(length) } },
      {},
      callback,
    );
    return callback;
  };

  it('caps the received file size', () => {
    expect(audioUploadLimits.limits.fileSize).toBe(MAX_AUDIO_UPLOAD_BYTES);
  });

  it('rejects an oversized declared request', () => {
    expect(check(MAX_AUDIO_UPLOAD_BYTES * 2)).toHaveBeenCalledWith(
      expect.any(PayloadTooLargeException),
      false,
    );
  });

  it('accepts a request within the limit', () => {
    expect(check(1024)).toHaveBeenCalledWith(null, true);
  });
});
