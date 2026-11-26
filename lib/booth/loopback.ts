/**
 * Whether an address is this machine. Kept apart from the rest of the gate so it
 * can be tested without pulling in Next's request context or the database.
 */
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]|::1|0:0:0:0:0:0:0:1)$/i;

export function isLoopbackHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  return LOOPBACK.test(name);
}

/** A proxy hop means the request started somewhere else, whatever Host says. */
export function forwardedIsLocal(forwarded: string | null | undefined): boolean {
  if (!forwarded) return true;
  return forwarded.split(',').every((ip) => isLoopbackHost(ip.trim()));
}
