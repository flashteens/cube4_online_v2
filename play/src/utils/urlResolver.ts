/**
 * Cube4 Online — Deployment-aware URL resolution for subpath & subdomain hosting.
 * Author: FlashTeens
 */

export interface PlayUrlEnv {
  websiteUrl?: string;
  apiBaseUrl?: string;
  wsPath?: string;
}

function normalizeSameOriginPrefix(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  const withoutTrailing = trimmed.replace(/\/+$/, '');
  return withoutTrailing;
}

/**
 * Extracts the mount prefix when the play client is hosted under `<prefix>/play/`.
 * Examples:
 *  - "/cube4/play/"       -> "/cube4"
 *  - "/play/"             -> ""
 *  - "/games/cube4/play"  -> "/games/cube4"
 *  - "/"                  -> null (standalone dev server at root)
 */
export function extractMountPrefixFromPlayPathname(pathname: string | undefined): string | null {
  if (!pathname) return null;
  const match = pathname.match(/^(.*)\/play(?:\/.*)?$/);
  if (!match) return null;
  return (match[1] ?? '').replace(/\/+$/, '');
}

/**
 * Resolves the Cube4 landing/documentation website URL so links from `play/`
 * stay synchronized with both root/subdomain deployments and subpath proxies
 * (e.g., `/cube4/play/` -> `/cube4/`).
 */
export function resolveWebsiteUrl(env: PlayUrlEnv, pathname?: string): string {
  const explicit = env.websiteUrl?.trim();
  if (explicit) return explicit;

  const apiPrefix = normalizeSameOriginPrefix(env.apiBaseUrl);
  if (apiPrefix !== null) {
    return `${apiPrefix}/`;
  }

  const wsPrefixRaw = normalizeSameOriginPrefix(env.wsPath);
  if (wsPrefixRaw !== null && wsPrefixRaw.endsWith('/ws')) {
    const prefix = wsPrefixRaw.slice(0, -'/ws'.length).replace(/\/+$/, '');
    return `${prefix}/`;
  }

  const runtimePrefix = extractMountPrefixFromPlayPathname(pathname);
  if (runtimePrefix !== null) {
    return `${runtimePrefix}/`;
  }

  return '/';
}

/**
 * Resolves the WebSocket endpoint path so online connections also follow
 * subpath deployments automatically when `VITE_DEFAULT_WS_URL` is not set.
 */
export function resolveWsPath(
  env: Pick<PlayUrlEnv, 'wsPath' | 'apiBaseUrl'>,
  pathname?: string,
): string {
  const explicit = env.wsPath?.trim();
  if (explicit) {
    return explicit.startsWith('/') ? explicit : `/${explicit}`;
  }

  const apiPrefix = normalizeSameOriginPrefix(env.apiBaseUrl);
  if (apiPrefix !== null) {
    return `${apiPrefix}/ws`;
  }

  const runtimePrefix = extractMountPrefixFromPlayPathname(pathname);
  if (runtimePrefix !== null) {
    return `${runtimePrefix}/ws`;
  }

  return '/ws';
}
