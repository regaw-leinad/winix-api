import { describe, it, expect } from 'vitest';
import { signIotWebsocketUrl } from '../src/events/iot-url';

const CREDENTIALS = {
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  sessionToken: 'token/with+symbols=',
  expiresAt: 0,
};

describe('signIotWebsocketUrl', () => {
  it('signs the broker URL and appends the session token after the signature', () => {
    const url = signIotWebsocketUrl(CREDENTIALS, new Date('2026-12-21T22:30:00.123Z'));

    // Signature computed separately with Python's hmac for the same inputs.
    expect(url).toBe(
      'wss://aw8th5c7y0s10-ats.iot.us-east-1.amazonaws.com/mqtt'
      + '?X-Amz-Algorithm=AWS4-HMAC-SHA256'
      + '&X-Amz-Credential=AKIDEXAMPLE%2F20261221%2Fus-east-1%2Fiotdevicegateway%2Faws4_request'
      + '&X-Amz-Date=20261221T223000Z'
      + '&X-Amz-SignedHeaders=host'
      + '&X-Amz-Signature=e2c3e1fb3bfb4124390deb0bd0de62c68cda42557ee33bf16595491c03d75463'
      + '&X-Amz-Security-Token=token%2Fwith%2Bsymbols%3D',
    );
  });
});
