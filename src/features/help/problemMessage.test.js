// Tests for the "Report a problem" message (FE13 part A): it holds the technical details and nothing else, even
// when it's handed more; the real Android version is used when the browser gives it.
import { describe, expect, it } from 'vitest';
import { translate } from '../../i18n/translate.js';
import { problemMessage, systemVersions } from './problemMessage.js';

const t = (key, params) => translate('en', key, params);
const details = { appVersion: '0.1.0', serverVersion: '0.1.0', deviceCode: 'K7M', unsent: 3, error: { code: 'INTERNAL_ERROR', requestId: 'c9ef-1', message: 'Ama owes 50' }, system: 'Android 14, Chrome 143' };

describe('report a problem', () => {
  it('holds exactly the technical details', () => {
    const text = problemMessage(t, { ...details, name: 'Ama Mensah', phone: '0241234567' });
    for (const part of ['0.1.0', 'K7M', '3', 'INTERNAL_ERROR · c9ef-1', 'Android 14, Chrome 143']) expect(text).toContain(part);
    expect(text).not.toMatch(/Ama|0241234567|owes/);
  });
  it('shows a dash for what isn\'t known', () => {
    expect(problemMessage(t, { ...details, serverVersion: null, deviceCode: null, error: null })).toContain('Last error: —');
  });
  it('uses the real Android version when the browser gives it', async () => {
    const userAgent = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36';
    expect(await systemVersions({ userAgent })).toBe('Android 10, Chrome 143');
    expect(await systemVersions({ userAgent, userAgentData: { platform: 'Android', getHighEntropyValues: async () => ({ platformVersion: '14.0.0' }) } })).toBe('Android 14.0.0, Chrome 143');
  });
});
