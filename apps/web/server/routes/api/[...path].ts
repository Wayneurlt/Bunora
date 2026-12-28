/**
 * Forwards every /api request to the Bunora API, so the browser only ever
 * talks to this site and the session cookie stays first-party.
 *
 * The API sees this server as the caller, so the visitor's own IP is passed
 * on (for login rate limits and the audit log) together with a shared secret;
 * the API only believes the IP when the secret matches its PROXY_SECRET.
 */
export default defineEventHandler((event) => {
  const { apiUrl, apiProxySecret } = useRuntimeConfig(event);
  const target = `${String(apiUrl).replace(/\/+$/, '')}${event.path}`;
  return proxyRequest(event, target, {
    headers: {
      'x-bunora-client-ip': getRequestIP(event, { xForwardedFor: true }) ?? '',
      'x-bunora-proxy-secret': String(apiProxySecret ?? ''),
    },
  });
});
