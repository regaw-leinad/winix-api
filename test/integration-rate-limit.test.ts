import { describe, it, expect, beforeAll } from 'vitest';
import { WinixAccount, WinixClient, RateLimitError } from '../src';

const USERNAME = process.env.WINIX_USERNAME;
const PASSWORD = process.env.WINIX_PASSWORD;
const DEVICE_ID = process.env.WINIX_DEVICE_ID;

const canRun = USERNAME && PASSWORD && DEVICE_ID;

describe.runIf(canRun)('rate limiting integration', () => {
  let identityId: string;

  beforeAll(async () => {
    const account = await WinixAccount.fromCredentials(USERNAME!, PASSWORD!);
    identityId = account.getIdentityId();
  }, 30_000);

  it('should throw RateLimitError with Winix\'s Retry-After once a device is over its limit', async () => {
    const client = new WinixClient(identityId);

    let requestCount = 0;
    let error: unknown;

    while (!error && requestCount < 100) {
      try {
        await client.getDeviceStatus(DEVICE_ID!);
        requestCount++;
      } catch (e) {
        error = e;
      }
    }

    expect(error).toBeInstanceOf(RateLimitError);
    expect(requestCount).toBeGreaterThan(0);
    expect((error as RateLimitError).retryAfterMs).toBeGreaterThan(0);
  }, 180_000);

  it('should not report an invalid device ID as a rate limit', async () => {
    const client = new WinixClient(identityId);

    await expect(client.getDeviceStatus('fake-device-id-does-not-exist')).rejects.not.toBeInstanceOf(RateLimitError);
  }, 15_000);
});
