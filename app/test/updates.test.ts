import { describe, expect, it } from 'vitest';
import { buildDate, compareBuilds, parseBuild, parseCode, updateError } from '../src/services/updates';

describe('update code', () => {
  it('accepts the address npm run qr shows', () => {
    expect(parseCode(' http://192.168.1.20:9100/daycut\n')).toBe('http://192.168.1.20:9100/daycut.apk');
  });
  it.each(['hello', '', 'http://192.168.1.20:9100/', 'http://example.com/other.apk', 'file:///daycut', 'javascript:alert(1)'])('refuses %j', (text) => {
    expect(parseCode(text)).toBeNull();
  });
});

describe('build', () => {
  it('reads what npm run qr serves', () => {
    expect(parseBuild({ app: 'daycut', version: '1.0', build: 29_900_000, size: 5 })).toEqual({ version: '1.0', build: 29_900_000, size: 5 });
  });
  it.each([null, 'x', {}, { app: 'other', version: '1.0', build: 2, size: 5 }, { app: 'daycut', version: '1.0', build: '2', size: 5 }])('refuses %j', (raw) => {
    expect(() => parseBuild(raw)).toThrow();
  });
  it('is newer, the same or older', () => {
    expect([compareBuilds(3, 2), compareBuilds(2, 2), compareBuilds(1, 2)]).toEqual(['newer', 'same', 'older']);
  });
  it('has a date, except builds numbered before this feature', () => {
    expect(buildDate(1)).toBe('');
    expect(buildDate(29_900_000)).toMatch(/2026/);
  });
});

it('warns that removing the app deletes the clips when the key differs', () => {
  expect(updateError({ code: 'OTHER_KEY' })).toMatch(/deletes the projects and clips/);
  expect(updateError(new Error('x'))).toMatch(/could not be downloaded/);
});
