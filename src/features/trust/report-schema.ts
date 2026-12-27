import { z } from 'zod'

export const DESCRIPTION_MAX = 2000

/**
 * Ruling R7-2: a reason always (one of the server's codes); words only when the reason is "Something else". The
 * server checks the same. The live API takes no photos.
 */
export const reportSchema = z
  .object({
    // Nothing is chosen at first; the transform turns "nothing" into the message and narrows the type
    reason: z
      .string()
      .nullable()
      .transform((reason, ctx) => {
        if (reason) return reason
        ctx.addIssue({ code: 'custom', message: 'Choose what’s wrong.' })
        return z.NEVER
      }),
    description: z.string().trim().max(DESCRIPTION_MAX, `Keep it under ${DESCRIPTION_MAX} characters.`),
    alsoBlock: z.boolean(),
  })
  .superRefine(({ reason, description }, ctx) => {
    if (reason === 'OTHER' && description.length < 10) {
      ctx.addIssue({ code: 'custom', path: ['description'], message: 'Tell us what happened in a sentence or two.' })
    }
  })

export type ReportInput = z.input<typeof reportSchema>
export type ReportForm = z.output<typeof reportSchema>

export const emptyReport: ReportInput = { reason: null, description: '', alsoBlock: false }
