import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api/api-error'
import { photoProblem } from '@/lib/api/error-message'
import { isAcceptedPhoto, MAX_PHOTO_BYTES, PhotoTooLargeError, preparePhoto, scaledSize } from '@/lib/images/compress'

describe('photo sizing', () => {
  it('scales the long edge down to 2048px, keeping the shape', () => {
    expect(scaledSize(4032, 3024)).toEqual({ width: 2048, height: 1536 })
    expect(scaledSize(3024, 4032)).toEqual({ width: 1536, height: 2048 })
  })

  it('never enlarges a small photo', () => {
    expect(scaledSize(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('accepts JPG, PNG and WebP only', () => {
    expect(isAcceptedPhoto(new File([], 'a.jpg', { type: 'image/jpeg' }))).toBe(true)
    expect(isAcceptedPhoto(new File([], 'a.webp', { type: 'image/webp' }))).toBe(true)
    expect(isAcceptedPhoto(new File([], 'a.heic', { type: 'image/heic' }))).toBe(false)
    expect(isAcceptedPhoto(new File([], 'a.gif', { type: 'image/gif' }))).toBe(false)
  })

  it('caps photos at the server’s 5 MB', () => {
    expect(MAX_PHOTO_BYTES).toBe(5 * 1024 * 1024)
  })
})

/** A browser whose canvas encodes `encodes` (Safari hands back PNG when asked for WebP), at `bytes` per photo. */
function fakeBrowser({ encodes, bytes = 1000 }: { encodes: (asked: string) => string; bytes?: number }) {
  const asked: string[] = []
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 4032, height: 3024, close: () => {} }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => {},
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback, type = 'image/png') {
    asked.push(type)
    callback(new Blob([new Uint8Array(bytes)], { type: encodes(type) }))
  })
  return asked
}

const photo = (bytes = 3_000_000) => new File([new Uint8Array(bytes)], 'IMG_1.jpg', { type: 'image/jpeg' })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('preparing a photo on the device', () => {
  it('resizes to 2048px and encodes WebP where the browser can', async () => {
    const asked = fakeBrowser({ encodes: (type) => type })

    const prepared = await preparePhoto(photo())

    expect(asked).toEqual(['image/webp'])
    expect(prepared).toMatchObject({ width: 2048, height: 1536 })
    expect(prepared.blob.type).toBe('image/webp')
  })

  it('falls back to JPEG where the browser can’t encode WebP (Safari gives PNG)', async () => {
    const asked = fakeBrowser({ encodes: (type) => (type === 'image/webp' ? 'image/png' : type) })

    const prepared = await preparePhoto(photo())

    expect(asked).toEqual(['image/webp', 'image/jpeg'])
    expect(prepared.blob.type).toBe('image/jpeg')
  })

  it('refuses a photo still over 5 MB after preparing, before it is uploaded', async () => {
    fakeBrowser({ encodes: (type) => type, bytes: MAX_PHOTO_BYTES + 1 })

    await expect(preparePhoto(photo())).rejects.toBeInstanceOf(PhotoTooLargeError)
  })

  it('sends a photo the browser can’t read as it is when it fits, and refuses it when it doesn’t', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('cannot decode')))

    const small = photo(1000)
    expect((await preparePhoto(small)).blob).toBe(small)
    await expect(preparePhoto(photo(MAX_PHOTO_BYTES + 1))).rejects.toBeInstanceOf(PhotoTooLargeError)
  })
})

describe('a photo that didn’t upload says why, on that photo', () => {
  const http = (status: number) => new ApiError({ kind: 'http', status, code: 'UNKNOWN', message: 'x' })

  it('names the size, the file type, or the service being down', () => {
    expect(photoProblem(new PhotoTooLargeError())).toBe(
      'This photo is over 5 MB, even after resizing. Try another one.',
    )
    expect(photoProblem(http(413))).toBe('This photo is over 5 MB, even after resizing. Try another one.')
    expect(photoProblem(http(422))).toBe('We couldn’t use this photo. Use a JPG, PNG or WebP image.')
    expect(photoProblem(http(503))).toBe('Photo uploads aren’t working right now. Try again in a few minutes.')
  })
})
