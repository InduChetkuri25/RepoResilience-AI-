import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => {
  if (mode !== 'pages') return {}
  const destination = process.env.VITE_RR_WORKSPACE_URL
  if (destination) {
    const url = new URL(destination)
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new Error('VITE_RR_WORKSPACE_URL must be an HTTPS URL without credentials.')
    }
  }
  return {
      base: './',
      build: { outDir: 'dist-pages' },
      plugins: [{
        name: 'remove-local-install-metadata',
        transformIndexHtml(html) {
          return html.replace(/^.*rel="manifest".*\n/m, '')
          .replace('<head>', `<head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`)
        },
      }],
  }
})
