/**
 * Photos are prepared on the device before upload (PRD §7.8, roadmap Phase 3): long edge 2048px, WebP where the
 * browser can encode it and JPEG where it can't (Safari), and no bigger than the server's 5 MB.
 */

export const ACCEPTED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
/** `POST /media` takes up to 5 MB (OpenAPI document, 2026-12-26). */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const MAX_EDGE = 2048
const WEBP_QUALITY = 0.82
const JPEG_QUALITY = 0.85

export const isAcceptedPhoto = (file: File) => ACCEPTED_PHOTO_TYPES.includes(file.type)

export function scaledSize(width: number, height: number, maxEdge = MAX_EDGE) {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export type PreparedPhoto = { blob: Blob; width?: number; height?: number }

/** The photo is still over 5 MB after preparing it, so the server would refuse it (a 413). */
export class PhotoTooLargeError extends Error {
  constructor() {
    super('Photo over 5 MB')
    this.name = 'PhotoTooLargeError'
  }
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))

/**
 * Resizes and re-encodes a photo. Re-encoding through a canvas also drops EXIF, including GPS, though the
 * server strips it again (LST-06). If the browser can't decode the file, a small enough original goes as it is.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  let prepared: PreparedPhoto
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const { width, height } = scaledSize(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D canvas')
    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    // A browser that can't encode WebP hands back a PNG instead, which is far bigger: use JPEG there
    let blob = await encode(canvas, 'image/webp', WEBP_QUALITY)
    if (blob?.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', JPEG_QUALITY)
    if (!blob) throw new Error('Encoding failed')
    prepared = { blob, width, height }
  } catch {
    prepared = { blob: file }
  }
  if (prepared.blob.size > MAX_PHOTO_BYTES) throw new PhotoTooLargeError()
  return prepared
}
