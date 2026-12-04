// Tests for sending messages: the practice shop never opens WhatsApp or SMS, whatever the number; a real shop
// opens the right one; and no other file opens them itself, so nothing can get round the practice rule.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { openCustomerMessage, openSupportMessage } from './sendMessage.js';

const message = { e164: '+233241234567', text: 'Thank you & come again' };

describe('opening WhatsApp or SMS', () => {
  it('the practice shop never opens either', () => {
    const go = vi.fn();
    for (const channel of ['whatsapp', 'sms']) {
      expect(openCustomerMessage({ ...message, channel, business: { isPractice: true } }, go)).toBe(false);
    }
    expect(go).not.toHaveBeenCalled();
  });
  it('a real shop opens the one chosen, with the message ready', () => {
    const go = vi.fn();
    const business = { isPractice: false };
    expect(openCustomerMessage({ ...message, channel: 'whatsapp', business }, go)).toBe(true);
    expect(openCustomerMessage({ ...message, channel: 'sms', business }, go)).toBe(true);
    expect(go.mock.calls.flat()).toEqual([
      'https://wa.me/233241234567?text=Thank%20you%20%26%20come%20again',
      'sms:+233241234567?body=Thank%20you%20%26%20come%20again',
    ]);
  });
  it('Report a problem goes to support', () => {
    const go = vi.fn();
    openSupportMessage('233200000000', 'Hi', go);
    expect(go).toHaveBeenCalledWith('https://wa.me/233200000000?text=Hi');
  });
  it('no other file in the app opens WhatsApp or SMS itself', () => {
    const src = new URL('..', import.meta.url).pathname;
    const files = readdirSync(src, { recursive: true }).filter((f) => /\.jsx?$/.test(f) && !/\.test\.js$/.test(f) && f !== join('lib', 'sendMessage.js'));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => /wa\.me\/|whatsapp:\/\/|api\.whatsapp|['"`]sms:/.test(readFileSync(join(src, f), 'utf8')))).toEqual([]);
  });
});
