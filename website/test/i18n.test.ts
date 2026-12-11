import { describe, expect, it } from 'vitest';
import en from '../src/i18n/locales/en.json';
import zhTW from '../src/i18n/locales/zh-TW.json';

describe('@cube4/website i18n parity', () => {
  it('has identical translation keys in zh-TW and en', () => {
    const zhKeys = Object.keys(zhTW).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);
  });
});
