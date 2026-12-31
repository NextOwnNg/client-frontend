import { defineConfig } from '@hey-api/openapi-ts'

/**
 * Generates the API types and SDK from the committed spec snapshot (openapi/nextown.json).
 * Refresh the snapshot with `npm run api:pull`, then `npm run api:generate`. Never edit the output by hand.
 */
export default defineConfig({
  input: './openapi/nextown.json',
  output: { path: './src/lib/api/generated' },
  plugins: [
    '@hey-api/typescript',
    '@hey-api/sdk',
    { name: '@hey-api/client-axios', runtimeConfigPath: '@/lib/api/sdk-config' },
  ],
})
