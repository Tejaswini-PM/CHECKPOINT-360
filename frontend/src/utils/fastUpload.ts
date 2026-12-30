/**
 * High-speed document upload utilities for CHECKPOINT 360:
 * - Smart client-side image resize & WebP compression (avoids unnecessary recompression)
 * - SHA-256 content hashing via Web Crypto API for duplicate & cache detection
 * - Concurrent XHR upload with real 0-100% progress & automatic limited retries
 * - Single batched OCR status polling
 */
import { apiUrl, getStoredToken } from '../api/client';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB limit
const MAX_IMAGE_DIM = 1280; // Crisp enough for plate/reg OCR, 4x-8x smaller uploads
const SKIP_COMPRESS_BYTES = 180 * 1024; // Already small -> skip recompression
const WEBP_QUALITY = 0.82;

export interface OptimizedFileResult {
  file: File;
  originalBytes: number;
  optimizedBytes: number;
  compressed: boolean;
  sha256: string;
  rotationApplied: number;
}

export async function sha256Hex(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function optimizeDocumentImage(
  file: File,
  rotationDeg = 0
): Promise<OptimizedFileResult> {
  const originalBytes = file.size;

  if (file.size === 0) {
    throw new Error('Selected file is empty.');
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      `File "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB (max allowed is 10 MB).`
    );
  }

  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const needsRotate = rotationDeg % 360 !== 0;

  if (!isImage && !isPdf) {
    throw new Error(`Unsupported format for "${file.name}". Allowed: JPG, JPEG, PNG, WEBP, PDF.`);
  }

  // Never recompress PDFs
  if (isPdf) {
    const hash = await sha256Hex(file);
    return {
      file,
      originalBytes,
      optimizedBytes: originalBytes,
      compressed: false,
      sha256: hash,
      rotationApplied: 0,
    };
  }

  // Decode image dimensions first
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to read image "${file.name}".`));
      el.src = imgUrl;
    });

    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    // Avoid unnecessary recompression if already compact & unrotated
    if (!needsRotate && file.size <= SKIP_COMPRESS_BYTES && maxSide <= MAX_IMAGE_DIM) {
      const hash = await sha256Hex(file);
      return {
        file,
        originalBytes,
        optimizedBytes: originalBytes,
        compressed: false,
        sha256: hash,
        rotationApplied: 0,
      };
    }

    const scale = maxSide > MAX_IMAGE_DIM ? MAX_IMAGE_DIM / maxSide : 1;
    const drawW = Math.max(1, Math.round(img.naturalWidth * scale));
    const drawH = Math.max(1, Math.round(img.naturalHeight * scale));
    const swap = rotationDeg % 180 !== 0;

    const canvas = document.createElement('canvas');
    canvas.width = swap ? drawH : drawW;
    canvas.height = swap ? drawW : drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const hash = await sha256Hex(file);
      return { file, originalBytes, optimizedBytes: originalBytes, compressed: false, sha256: hash, rotationApplied: 0 };
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

    // Prefer WebP; fall back to JPEG
    let blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', WEBP_QUALITY));
    let outMime = 'image/webp';
    let outExt = '.webp';
    if (!blob || blob.size === 0) {
      blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.84));
      outMime = 'image/jpeg';
      outExt = '.jpg';
    }

    // If recompression actually got bigger and we didn't rotate/resize, keep original
    if (!needsRotate && scale === 1 && blob && blob.size >= file.size) {
      const hash = await sha256Hex(file);
      return { file, originalBytes, optimizedBytes: originalBytes, compressed: false, sha256: hash, rotationApplied: 0 };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '');
    const outFile = new File([blob!], `${baseName}${outExt}`, { type: outMime });
    const hash = await sha256Hex(outFile);
    return {
      file: outFile,
      originalBytes,
      optimizedBytes: outFile.size,
      compressed: true,
      sha256: hash,
      rotationApplied: rotationDeg,
    };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export interface FastUploadResponse {
  document: Record<string, any>;
  message: string;
  clientUploadMs: number;
}

export function uploadDocumentWithProgress(
  file: File,
  docType: string,
  fileHash: string,
  onProgress: (pct: number) => void,
  maxRetries = 2
): Promise<FastUploadResponse> {
  const attempt = (retryIdx: number): Promise<FastUploadResponse> =>
    new Promise((resolve, reject) => {
      const t0 = performance.now();
      const xhr = new XMLHttpRequest();
      const token = getStoredToken();

      xhr.open('POST', apiUrl('/api/documents/scan-fast'), true);
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.timeout = 45000;

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
        }
      };

      const maybeRetry = (err: Error, retryable: boolean) => {
        if (retryable && retryIdx < maxRetries) {
          const backoffMs = 600 * Math.pow(2, retryIdx);
          onProgress(0);
          window.setTimeout(() => {
            attempt(retryIdx + 1).then(resolve).catch(reject);
          }, backoffMs);
        } else {
          reject(err);
        }
      };

      xhr.onload = () => {
        const elapsed = Math.round(performance.now() - t0);
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          try {
            const parsed = JSON.parse(xhr.responseText);
            resolve({ ...parsed, clientUploadMs: elapsed });
          } catch {
            reject(new Error('Invalid server response.'));
          }
          return;
        }
        let msg = `Upload failed (${xhr.status})`;
        try {
          const errJson = JSON.parse(xhr.responseText);
          if (errJson?.detail) msg = errJson.detail;
        } catch {}
        // Retry only on transient 5xx/408/429
        maybeRetry(new Error(msg), xhr.status >= 500 || xhr.status === 408 || xhr.status === 429);
      };

      xhr.onerror = () => maybeRetry(new Error('Network error during upload.'), true);
      xhr.ontimeout = () => maybeRetry(new Error('Upload timed out on slow connection.'), true);

      const fd = new FormData();
      fd.append('file', file);
      fd.append('doc_type', docType);
      fd.append('file_hash_hint', fileHash);
      xhr.send(fd);
    });

  return attempt(0);
}

export async function pollBatchDocumentStatus(
  documentIds: string[]
): Promise<Record<string, any>[]> {
  if (documentIds.length === 0) return [];
  const token = getStoredToken();
  const res = await fetch(apiUrl('/api/documents/status/batch'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ document_ids: documentIds }),
  });
  if (!res.ok) throw new Error(`Status poll failed (${res.status})`);
  const data = await res.json();
  return data.documents || [];
}

/** Run async tasks with a configurable max concurrency limit. */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const max = Math.max(1, limit);
  let idx = 0;
  const runners = Array.from({ length: Math.min(max, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}
