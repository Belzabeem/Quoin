import { PayloadTooLargeException } from '@nestjs/common';
import { IsOptional, IsString, IsUUID } from 'class-validator';

export const MAX_AUDIO_UPLOAD_BYTES =
  Number(process.env.MAX_AUDIO_UPLOAD_BYTES) > 0
    ? Number(process.env.MAX_AUDIO_UPLOAD_BYTES)
    : 10 * 1024 * 1024;

/** Room for multipart boundaries and text fields around the file. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/**
 * `fileSize` caps the bytes actually received; the filter rejects a request
 * that already declares too much. Both surface as 413 Payload Too Large.
 */
export const audioUploadLimits = {
  limits: { fileSize: MAX_AUDIO_UPLOAD_BYTES },
  fileFilter: (
    req: { headers: Record<string, any> },
    _file: unknown,
    callback: (error: Error | null, accept: boolean) => void,
  ) => {
    const declared = Number(req.headers['content-length']);
    if (declared > MAX_AUDIO_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES) {
      callback(new PayloadTooLargeException('File too large'), false);
      return;
    }
    callback(null, true);
  },
};

export class UploadAudioDto {
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsString()
  metadata?: string; // JSON string
}
