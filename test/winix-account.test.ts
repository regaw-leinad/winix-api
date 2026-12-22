import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WinixAccount } from '../src';

// Minimal mocks: skip Cognito SRP + mobile API entirely, drive the factory via WinixAuth.refresh.
vi.mock('../src/account/winix-auth', async () => {
  const actual = await vi.importActual<typeof import('../src/account/winix-auth')>('../src/account/winix-auth');
  return {
    ...actual,
    WinixAuth: {
      refresh: vi.fn(),
    },
  };
});

vi.mock('../src/account/winix-crypto', async () => {
  const actual = await vi.importActual<typeof import('../src/account/winix-crypto')>('../src/account/winix-crypto');
  return {
    ...actual,
    mobilePost: vi.fn().mockResolvedValue({ resultCode: '200', resultMessage: 'ok' }),
  };
});

vi.mock('@aws-sdk/client-cognito-identity', () => {
  class CognitoIdentity {
    async getId() {
      return { IdentityId: 'us-east-1:resolved-identity-id' };
    }

    async getCredentialsForIdentity(input: unknown) {
      return getCredentialsForIdentity(input);
    }
  }
  return { CognitoIdentity };
});

const getCredentialsForIdentity = vi.hoisted(() => vi.fn());

// JWT with sub claim, unsigned. Payload decodes to { sub: "user-sub-123" }.
const FAKE_JWT = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ1c2VyLXN1Yi0xMjMifQ.';

describe('WinixAccount.getIdentityId', () => {
  beforeEach(async () => {
    const { WinixAuth } = await import('../src/account/winix-auth');
    vi.mocked(WinixAuth.refresh).mockResolvedValue({
      accessToken: FAKE_JWT,
      idToken: FAKE_JWT,
      refreshToken: 'refresh-token',
      userId: 'user-sub-123',
      expiresAt: Date.now() + 3600_000,
    });
  });

  it('returns the identityId resolved during session establishment', async () => {
    const account = await WinixAccount.fromExistingAuth({
      username: 'u@example.com',
      refreshToken: 'refresh-token',
      userId: 'user-sub-123',
    });

    expect(account.getIdentityId()).toBe('us-east-1:resolved-identity-id');
  });
});

describe('WinixAccount.getAwsCredentials', () => {
  const EXISTING_AUTH = { username: 'u@example.com', refreshToken: 'refresh-token', userId: 'user-sub-123' };

  beforeEach(async () => {
    const { WinixAuth } = await import('../src/account/winix-auth');
    vi.mocked(WinixAuth.refresh).mockResolvedValue({
      accessToken: FAKE_JWT,
      idToken: FAKE_JWT,
      refreshToken: 'refresh-token',
      userId: 'user-sub-123',
      expiresAt: Date.now() + 3600_000,
    });
    getCredentialsForIdentity.mockReset();
  });

  it('exchanges the login for temporary credentials', async () => {
    getCredentialsForIdentity.mockResolvedValue({
      Credentials: {
        AccessKeyId: 'AKIDEXAMPLE',
        SecretKey: 'secret',
        SessionToken: 'token',
        Expiration: new Date('2026-12-21T23:30:00Z'),
      },
    });
    const account = await WinixAccount.fromExistingAuth(EXISTING_AUTH);

    expect(await account.getAwsCredentials()).toEqual({
      accessKeyId: 'AKIDEXAMPLE',
      secretAccessKey: 'secret',
      sessionToken: 'token',
      expiresAt: Date.UTC(2026, 11, 21, 23, 30),
    });
    expect(getCredentialsForIdentity).toHaveBeenCalledWith({
      IdentityId: 'us-east-1:resolved-identity-id',
      Logins: { 'cognito-idp.us-east-1.amazonaws.com/us-east-1_Ofd50EosD': FAKE_JWT },
    });
  });

  it('throws when the credentials come back incomplete', async () => {
    getCredentialsForIdentity.mockResolvedValue({ Credentials: { AccessKeyId: 'AKIDEXAMPLE' } });
    const account = await WinixAccount.fromExistingAuth(EXISTING_AUTH);

    await expect(account.getAwsCredentials()).rejects.toThrow('incomplete credentials');
  });
});

describe('WinixAccount token refresh', () => {
  const EXISTING_AUTH = { username: 'u@example.com', refreshToken: 'refresh-token', userId: 'user-sub-123' };
  const MINUTE = 60_000;

  async function accountExpiringIn(ms: number) {
    const { WinixAuth } = await import('../src/account/winix-auth');
    const refresh = vi.mocked(WinixAuth.refresh);
    refresh.mockReset();
    refresh.mockResolvedValue({
      accessToken: FAKE_JWT,
      idToken: FAKE_JWT,
      refreshToken: 'refresh-token',
      userId: 'user-sub-123',
      expiresAt: Date.now() + ms,
    });
    const account = await WinixAccount.fromExistingAuth(EXISTING_AUTH);
    refresh.mockClear();
    return { account, refresh };
  }

  it('keeps a token that has plenty of time left', async () => {
    const { account, refresh } = await accountExpiringIn(30 * MINUTE);

    await account.getDevices();

    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes a token that is about to expire', async () => {
    const { account, refresh } = await accountExpiringIn(5 * MINUTE);

    await account.getDevices();

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('refreshes a token that expired a moment ago', async () => {
    const { account, refresh } = await accountExpiringIn(-MINUTE);

    await account.getDevices();

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('WinixAccount.getModelCatalog', () => {
  const C710_GROUP = {
    modelGroupId: 'C710_US',
    modelId: 'C710_US',
    modelGroupName: 'C710',
    region: 'US',
    modelInfoList: [{
      modelGroupId: 'C710_US',
      modelId: 'C710_US',
      modelName: 'C710',
      productGroup: 'Air01',
      productGroupName: 'Air Purifier (US)',
      controlInfoList: [{
        attrId: 'A16', attrNm: 'Display Brightness', attrEnm: 'Display Brightness',
        attrVal: '100:100%/70:70%/30:30%/0:OFF', attrEval: '100:100%/70:70%/30:30%/0:OFF',
        min: '', max: '', interval: '', controlYn: 'Y', scheduleYn: 'Y',
      }],
      filterInfoList: [{ filterSeq: 1, filterName: 'HEPA Filter', filterNameEn: 'HEPA Filter', filterMaxLife: 6480 }],
      sensorInfoList: [{
        attrId: 'S04', attrNm: 'Dust Sensor PM2.5 Value', attrEnm: 'Dust Sensor PM2.5 Value',
        attrVal: '35:Good/55:Fair/150:Poor/200:Very Poor', attrEval: '35:Good/55:Fair/150:Poor/200:Very Poor',
        min: '0', max: '200', interval: '1',
      }],
    }],
  };

  beforeEach(async () => {
    const { WinixAuth } = await import('../src/account/winix-auth');
    vi.mocked(WinixAuth.refresh).mockResolvedValue({
      accessToken: FAKE_JWT,
      idToken: FAKE_JWT,
      refreshToken: 'refresh-token',
      userId: 'user-sub-123',
      expiresAt: Date.now() + 3600_000,
    });
  });

  it('returns the model groups from getAllModelGroupInfoList', async () => {
    const { mobilePost } = await import('../src/account/winix-crypto');
    const account = await WinixAccount.fromExistingAuth({
      username: 'u@example.com',
      refreshToken: 'refresh-token',
      userId: 'user-sub-123',
    });
    vi.mocked(mobilePost).mockResolvedValueOnce({ resultCode: '200', resultMessage: 'SUCCESS', modelGroupInfoList: [C710_GROUP] });

    const catalog = await account.getModelCatalog();

    expect(catalog).toEqual([C710_GROUP]);
    const [url, payload] = vi.mocked(mobilePost).mock.calls.at(-1)!;
    expect(url).toBe('https://us.mobile.winix-iot.com/getAllModelGroupInfoList');
    expect(payload).toMatchObject({ accessToken: FAKE_JWT, osType: 'android', appVersion: '1.5.7' });
  });
});
