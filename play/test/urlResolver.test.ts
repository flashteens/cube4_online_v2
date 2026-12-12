import { describe, expect, it } from 'vitest';
import {
  extractMountPrefixFromPlayPathname,
  resolveWebsiteUrl,
  resolveWsPath,
} from '../src/utils/urlResolver';

describe('@cube4/play urlResolver', () => {
  it('extracts mount prefix from play pathnames', () => {
    expect(extractMountPrefixFromPlayPathname('/cube4/play/')).toBe('/cube4');
    expect(extractMountPrefixFromPlayPathname('/cube4/play')).toBe('/cube4');
    expect(extractMountPrefixFromPlayPathname('/games/cube4/play/room')).toBe('/games/cube4');
    expect(extractMountPrefixFromPlayPathname('/play/')).toBe('');
    expect(extractMountPrefixFromPlayPathname('/')).toBeNull();
  });

  it('resolves website URL from explicit VITE_WEBSITE_URL first', () => {
    expect(
      resolveWebsiteUrl(
        {
          websiteUrl: 'https://cube4.example.com/',
          apiBaseUrl: '/cube4',
          wsPath: '/cube4/ws',
        },
        '/cube4/play/',
      ),
    ).toBe('https://cube4.example.com/');

    expect(resolveWebsiteUrl({ websiteUrl: '/custom/' }, '/play/')).toBe('/custom/');
  });

  it('syncs website URL with ftmc_website_entry pathModeBuildEnv (VITE_API_BASE_URL / VITE_WS_PATH)', () => {
    expect(
      resolveWebsiteUrl(
        {
          apiBaseUrl: '/cube4',
          wsPath: '/cube4/ws',
        },
        '/cube4/play/',
      ),
    ).toBe('/cube4/');

    expect(
      resolveWebsiteUrl(
        {
          wsPath: '/cube4/ws',
        },
        '/cube4/play/',
      ),
    ).toBe('/cube4/');
  });

  it('derives website URL from runtime pathname when no env vars are set', () => {
    expect(resolveWebsiteUrl({}, '/cube4/play/')).toBe('/cube4/');
    expect(resolveWebsiteUrl({}, '/play/')).toBe('/');
    expect(resolveWebsiteUrl({}, '/')).toBe('/');
  });

  it('ignores external API origins when deriving website URL and falls back to pathname', () => {
    expect(
      resolveWebsiteUrl(
        {
          apiBaseUrl: 'https://api.cube4.example.com',
        },
        '/cube4/play/',
      ),
    ).toBe('/cube4/');
  });

  it('resolves WebSocket path from env or runtime mount prefix', () => {
    expect(resolveWsPath({ wsPath: '/cube4/ws' }, '/cube4/play/')).toBe('/cube4/ws');
    expect(resolveWsPath({ apiBaseUrl: '/cube4' }, '/cube4/play/')).toBe('/cube4/ws');
    expect(resolveWsPath({}, '/cube4/play/')).toBe('/cube4/ws');
    expect(resolveWsPath({}, '/play/')).toBe('/ws');
    expect(resolveWsPath({}, '/')).toBe('/ws');
  });
});
