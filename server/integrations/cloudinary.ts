/**
 * Signed Cloudinary REST Media Storage Integration (`server/integrations/cloudinary.ts`)
 * Zero third-party SDK bloat — uses Node's built-in `crypto` + `fetch`.
 */
import crypto from 'crypto';
import { getServerConfig } from '../../config/env';
import { HttpError } from '../utils';

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  width: number;
  height: number;
  bytes: number;
  format: string;
}

export function isCloudinaryConfigured(): boolean {
  const { cloudinary } = getServerConfig();
  return Boolean(cloudinary.cloudName && cloudinary.apiKey && cloudinary.apiSecret);
}

export function getCloudinaryStatus() {
  const { cloudinary } = getServerConfig();
  const configured = Boolean(cloudinary.cloudName && cloudinary.apiKey && cloudinary.apiSecret);
  return {
    configured,
    cloudName: cloudinary.cloudName || null,
    uploadFolder: cloudinary.uploadFolder || 'brelvano/products',
  };
}

export function createCloudinarySignature(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto
    .createHash('sha1')
    .update(`${sorted}${apiSecret}`)
    .digest('hex');
}

export async function uploadImageToCloudinary(options: {
  buffer: Buffer;
  mime: string;
  folder?: string;
}): Promise<CloudinaryUploadResult> {
  const { cloudinary } = getServerConfig();
  if (!cloudinary.cloudName || !cloudinary.apiKey || !cloudinary.apiSecret) {
    throw new HttpError(
      503,
      'Cloudinary media storage is not configured on the server.',
      'CLOUDINARY_UNAVAILABLE',
    );
  }

  const folder = (options.folder || cloudinary.uploadFolder || 'brelvano/products')
    .replace(/[^a-zA-Z0-9/_-]/g, '')
    .replace(/^\/+|\/+$/g, '') || 'brelvano/products';
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createCloudinarySignature({ folder, timestamp }, cloudinary.apiSecret);

  const form = new FormData();
  form.append('file', `data:${options.mime};base64,${options.buffer.toString('base64')}`);
  form.append('api_key', cloudinary.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/image/upload`;
  const resp = await fetch(endpoint, { method: 'POST', body: form });
  const json = (await resp.json().catch(() => ({}))) as {
    secure_url?: string;
    url?: string;
    public_id?: string;
    width?: number;
    height?: number;
    bytes?: number;
    format?: string;
    error?: { message?: string };
  };

  if (!resp.ok || (!json.secure_url && !json.url) || !json.public_id) {
    throw new HttpError(
      502,
      json.error?.message || 'Cloudinary image upload failed.',
      'CLOUDINARY_UPLOAD_FAILED',
    );
  }

  return {
    url: String(json.secure_url || json.url),
    publicId: String(json.public_id),
    width: Number(json.width || 0),
    height: Number(json.height || 0),
    bytes: Number(json.bytes || options.buffer.length),
    format: String(json.format || ''),
  };
}

export async function deleteCloudinaryImage(publicId: string): Promise<{ ok: boolean }> {
  const cleanId = String(publicId || '').trim();
  const { cloudinary } = getServerConfig();
  if (!cleanId || !cloudinary.cloudName || !cloudinary.apiKey || !cloudinary.apiSecret) {
    return { ok: false };
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createCloudinarySignature({ public_id: cleanId, timestamp }, cloudinary.apiSecret);
  const body = new URLSearchParams({
    public_id: cleanId,
    api_key: cloudinary.apiKey,
    timestamp: String(timestamp),
    signature,
  });

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/image/destroy`;
  try {
    const resp = await fetch(endpoint, { method: 'POST', body });
    const json = (await resp.json().catch(() => ({}))) as { result?: string };
    return { ok: resp.ok && (json.result === 'ok' || json.result === 'not found') };
  } catch {
    return { ok: false };
  }
}
