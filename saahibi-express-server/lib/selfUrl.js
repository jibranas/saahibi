/**
 * Base URL for requests the server makes to its own routes.
 *
 * On Vercel there is no listening process behind 127.0.0.1, so the request
 * goes back through the deployment's public host instead. Production uses the
 * project domain because per-deployment URLs sit behind Deployment Protection.
 */
export function selfBaseUrl() {
  if (process.env.VERCEL) {
    const host =
      process.env.VERCEL_ENV === 'production'
        ? process.env.VERCEL_PROJECT_PRODUCTION_URL
        : process.env.VERCEL_URL;
    if (host) return `https://${host}`;
  }
  const port = Number(process.env.PORT) || 3000;
  return `http://127.0.0.1:${port}`;
}
