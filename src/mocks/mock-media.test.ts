import { describe, expect, it } from 'vitest'
import { refuseUpload } from '@/mocks/handlers/selling'

/** A file-like value: size and type are all the rules read (multipart uploads can't run under jsdom here). */
const photo = (type: string, size: number) => ({ type, size }) as File

describe('mock media upload rules, as the live API documents them', () => {
  it('accepts a JPEG, PNG or WebP photo up to 5 MB with alt text', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(refuseUpload(photo(type, 5 * 1024 * 1024), 'Front of the item')).toBeNull()
    }
  })

  it('refuses a wrong type, or missing or over-long alt text, with a 422 naming the field', () => {
    expect(refuseUpload(photo('image/gif', 10), 'Front')).toMatchObject({
      status: 422,
      extra: { field_errors: { file: expect.stringMatching(/JPEG/) as unknown } },
    })
    expect(refuseUpload(photo('image/jpeg', 10), null)?.extra).toHaveProperty('field_errors.alt')
    expect(refuseUpload(photo('image/jpeg', 10), '  ')?.status).toBe(422)
    expect(refuseUpload(photo('image/jpeg', 10), 'x'.repeat(501))?.status).toBe(422)
    expect(refuseUpload(null, 'Front')?.extra).toHaveProperty('field_errors.file')
  })

  it('refuses a photo over 5 MB with a 413', () => {
    expect(refuseUpload(photo('image/jpeg', 5 * 1024 * 1024 + 1), 'Front')).toMatchObject({
      status: 413,
      code: 'FILE_TOO_LARGE',
    })
  })
})
