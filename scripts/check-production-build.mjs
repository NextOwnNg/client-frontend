#!/usr/bin/env node
/**
 * Builds the app as production does (VITE_API_MODE=live) and checks what every first visit downloads: the entry
 * script and everything it imports statically. None of it may carry the mock's sign-in or sample member, and
 * the mock worker may only be loaded on demand (in production nothing is mocked, so it never loads).
 *   npm run check:prod
 */
import { execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FORBIDDEN = ['nextown-pilot', 'tolu@nextown.example', 'signInAs', 'mockServiceWorker.js']

const out = mkdtempSync(join(tmpdir(), 'nextown-prod-'))
try {
  execSync(`npx vite build --outDir ${out} --emptyOutDir`, {
    stdio: 'inherit',
    env: { ...process.env, VITE_API_MODE: 'live' },
  })
  const html = readFileSync(join(out, 'index.html'), 'utf8')
  const entry = /<script type="module"[^>]*src="\/([^"]+)"/.exec(html)?.[1]
  if (!entry) throw new Error('No entry script in index.html')

  // The static import graph from the entry: what loads before any lazy chunk
  const seen = new Set()
  const queue = [entry]
  while (queue.length) {
    const file = queue.shift()
    if (seen.has(file)) continue
    seen.add(file)
    const code = readFileSync(join(out, file), 'utf8')
    for (const [, dep] of code.matchAll(/(?:^|[;\n])import[^"'()]*?["']\.\/([^"']+\.js)["']/g))
      queue.push(`assets/${dep}`)
  }

  const problems = []
  for (const file of seen) {
    const code = readFileSync(join(out, file), 'utf8')
    for (const word of FORBIDDEN) if (code.includes(word)) problems.push(`${file} contains "${word}"`)
  }
  if (problems.length) {
    console.error(`\nProduction build check failed:\n  ${problems.join('\n  ')}`)
    process.exit(1)
  }
  console.log(`\nProduction build check passed: ${seen.size} first-load files carry no mock sign-in or sample data.`)
} finally {
  rmSync(out, { recursive: true, force: true })
}
