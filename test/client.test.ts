import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios, { AxiosError, AxiosHeaders } from 'axios';
import { WinixClient, RateLimitError, NoDataError, UpstreamUnavailableError, Power } from '../src';
import { WINIX_APP } from '../src/winix-app';
import { REQUEST_TIMEOUT_MS } from '../src/http';

vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  return {
    ...actual,
    default: {
      get: vi.fn(),
    },
  };
});

const mockedAxiosGet = vi.mocked(axios.get);

function createAxiosError(status: number, headers: Record<string, string> = {}): AxiosError {
  return new AxiosError(
    `Request failed with status code ${status}`,
    String(status),
    undefined,
    undefined,
    {
      status,
      data: { message: 'error' },
      statusText: 'error',
      headers,
      config: { headers: new AxiosHeaders() },
    },
  );
}

const DEVICE_ID = 'test-device-123';
const IDENTITY_ID = 'us-east-1:84008e15-d6af-4698-8646-66d05c1abe8b';

const mockStatusResponse = {
  data: {
    headers: { resultCode: 'S', resultMessage: 'success' },
    body: {
      data: [{
        attributes: {
          A02: '1',
          A03: '01',
          A04: '01',
          A21: '100',
        },
      }],
    },
  },
};

function statusResponse(attributes: Record<string, string>) {
  return {
    data: {
      headers: { resultCode: 'S', resultMessage: 'success' },
      body: { data: [{ attributes }] },
    },
  };
}

const mockSetResponse = {
  data: {
    headers: { resultCode: 'S', resultMessage: 'success' },
    body: {},
  },
};

describe('WinixClient', () => {
  let client: WinixClient;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    client = new WinixClient(IDENTITY_ID);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('construction', () => {
    it('throws if identityId is empty', () => {
      expect(() => new WinixClient('')).toThrow(/non-empty identityId/);
    });
  });

  describe('URL format', () => {
    it('uses identityId (not A211) in the control URL', async () => {
      mockedAxiosGet.mockResolvedValue(mockSetResponse);
      await client.setPower(DEVICE_ID, '1' as any);
      const calledUrl = mockedAxiosGet.mock.calls[0][0] as string;
      expect(calledUrl).toContain(`/common/control/devices/${DEVICE_ID}/${IDENTITY_ID}/A02:1`);
      expect(calledUrl).not.toContain('/A211/');
    });

    it('uses the plain status URL for reads', async () => {
      mockedAxiosGet.mockResolvedValue(mockStatusResponse);
      await client.getDeviceStatus(DEVICE_ID);
      const calledUrl = mockedAxiosGet.mock.calls[0][0] as string;
      expect(calledUrl).toBe(`https://us.api.winix-iot.com/common/event/sttus/devices/${DEVICE_ID}`);
    });

    // Pins the URL format for every setter. The instance refactor newly exposed these
    // (previously only setPower/Mode/Airflow/Plasmawave went through the rate-limited client);
    // ensures no wiring got dropped and no setter regresses to a hardcoded segment.
    it.each([
      ['setMode', (c: WinixClient) => c.setMode(DEVICE_ID, '01' as any), 'A03:01'],
      ['setAirflow', (c: WinixClient) => c.setAirflow(DEVICE_ID, '02' as any), 'A04:02'],
      ['setPlasmawave', (c: WinixClient) => c.setPlasmawave(DEVICE_ID, '1' as any), 'A07:1'],
      ['setChildLock', (c: WinixClient) => c.setChildLock(DEVICE_ID, '1' as any), 'A08:1'],
      ['setPollutionLamp', (c: WinixClient) => c.setPollutionLamp(DEVICE_ID, '1' as any), 'A09:1'],
      ['setUV', (c: WinixClient) => c.setUV(DEVICE_ID, '1' as any), 'A10:1'],
      ['setBrightness', (c: WinixClient) => c.setBrightness(DEVICE_ID, '1' as any), 'A16:1'],
      ['setTimer', (c: WinixClient) => c.setTimer(DEVICE_ID, '1' as any), 'A15:1'],
    ])('%s hits the identityId control URL', async (_name, call, expectedSegment) => {
      mockedAxiosGet.mockResolvedValue(mockSetResponse);
      await call(client);
      const calledUrl = mockedAxiosGet.mock.calls[0][0] as string;
      expect(calledUrl).toBe(
        `https://us.api.winix-iot.com/common/control/devices/${DEVICE_ID}/${IDENTITY_ID}/${expectedSegment}`,
      );
    });
  });

  describe('request headers', () => {
    const sentUserAgent = () => mockedAxiosGet.mock.calls[0][1]?.headers?.['User-Agent'];

    it('sends the Winix app User-Agent on status reads', async () => {
      mockedAxiosGet.mockResolvedValue(mockStatusResponse);
      await client.getDeviceStatus(DEVICE_ID);
      expect(sentUserAgent()).toBe(WINIX_APP.userAgent);
    });

    it('sends the Winix app User-Agent on control writes', async () => {
      mockedAxiosGet.mockResolvedValue(mockSetResponse);
      await client.setPower(DEVICE_ID, '1' as any);
      expect(sentUserAgent()).toBe(WINIX_APP.userAgent);
    });

    it('gives up on a request Winix leaves hanging', async () => {
      mockedAxiosGet.mockResolvedValue(mockSetResponse);
      await client.setPower(DEVICE_ID, '1' as any);
      expect(mockedAxiosGet.mock.calls[0][1]?.timeout).toBe(REQUEST_TIMEOUT_MS);
    });
  });

  describe('getDeviceStatus', () => {
    it('returns device status on success', async () => {
      mockedAxiosGet.mockResolvedValue(mockStatusResponse);
      const status = await client.getDeviceStatus(DEVICE_ID);
      expect(status.power).toBe('1');
      expect(status.mode).toBe('01');
      expect(status.airflow).toBe('01');
      expect(status.filterHours).toBe(100);
    });

    it('maps optional attributes when present', async () => {
      mockedAxiosGet.mockResolvedValue({
        data: {
          headers: { resultCode: 'S', resultMessage: 'success' },
          body: {
            data: [{
              attributes: {
                A02: '1', A03: '01', A04: '01', A21: '50',
                A07: '1', A08: '0', A09: '1', A10: '0',
                A15: '2', A16: '70',
                S04: '12', S07: '01', S08: '0.85', S14: '42',
              },
            }],
          },
        },
      });
      const status = await client.getDeviceStatus(DEVICE_ID);
      expect(status.plasmawave).toBe('1');
      expect(status.childLock).toBe('0');
      expect(status.pollutionLamp).toBe('1');
      expect(status.uv).toBe('0');
      expect(status.timer).toBe('2');
      expect(status.brightness).toBe('70');
      expect(status.pm25).toBe(12);
      expect(status.airQuality).toBe('01');
      expect(status.airQValue).toBe(0.85);
      expect(status.ambientLight).toBe(42);
    });

    it('reports a C545 status with its raw codes', async () => {
      const attributes = { A02: '1', A03: '01', A04: '01', A05: '01', A07: '1', A21: '2988', S07: '1.0', S08: '92', S14: '30' };
      mockedAxiosGet.mockResolvedValue(statusResponse(attributes));
      const status = await client.getDeviceStatus(DEVICE_ID);
      expect(status).toEqual({
        power: '1', mode: '01', airflow: '01', filterHours: 2988, attributes,
        aqi: '01', airQuality: '01', plasmawave: '1', airQValue: 92, ambientLight: 30,
      });
    });

    it('reports a C710 status with its raw codes', async () => {
      const attributes = {
        A02: '1', A03: '01', A04: '01', A05: '01', A07: '1', A08: '0', A16: '70', A21: '0',
        S03: '1.0', S04: '5', S14: '218', S18: '98',
      };
      mockedAxiosGet.mockResolvedValue(statusResponse(attributes));
      const status = await client.getDeviceStatus(DEVICE_ID);
      expect(status).toEqual({
        power: '1', mode: '01', airflow: '01', filterHours: 0, attributes,
        aqi: '01', plasmawave: '1', childLock: '0', brightness: '70',
        pm25Level: 1, pm25: 5, ambientLight: 218, airPurificationIndex: 98,
      });
    });

    it('reports CO2 and fan RPM on the purifiers that send them', async () => {
      mockedAxiosGet.mockResolvedValue(statusResponse({ A02: '1', A03: '01', A04: '01', A21: '0', S15: '820', S17: '612' }));
      const status = await client.getDeviceStatus(DEVICE_ID);
      expect(status.fanRpm).toBe(820);
      expect(status.co2).toBe(612);
    });

    it('reports AQI as sent, without mapping it to air quality', async () => {
      mockedAxiosGet.mockResolvedValue(statusResponse({ A02: '1', A03: '01', A04: '01', A21: '0', A05: '04' }));
      const status = await client.getDeviceStatus(DEVICE_ID);
      expect(status.aqi).toBe('04');
      expect(status.airQuality).toBeUndefined();
    });

    it.each([
      ['numeric poor', '2.5', '03'],
      ['numeric fair', '1.5', '02'],
      ['numeric good', '0.5', '01'],
      ['enum poor passthrough', '03', '03'],
    ])('parses air quality (%s)', async (_label, raw, expected) => {
      mockedAxiosGet.mockResolvedValue({
        data: {
          headers: { resultCode: 'S', resultMessage: 'success' },
          body: {
            data: [{
              attributes: { A02: '1', A03: '01', A04: '01', A21: '0', S07: raw },
            }],
          },
        },
      });
      const status = await client.getDeviceStatus(DEVICE_ID);
      expect(status.airQuality).toBe(expected);
    });

    it('throws RateLimitError on 403', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(403));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(RateLimitError);
    });

    it('throws RateLimitError on 429', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(429));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(RateLimitError);
    });

    it('wraps 5xx axios errors as UpstreamUnavailableError', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(500));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(UpstreamUnavailableError);
    });

    it('wraps 504 gateway timeout as UpstreamUnavailableError with HTTP code', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(504));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(/HTTP 504/);
    });

    it('wraps axios errors with no response (DNS/connect/timeout) as UpstreamUnavailableError', async () => {
      const err = new AxiosError('getaddrinfo EAI_AGAIN us.api.winix-iot.com', 'EAI_AGAIN');
      mockedAxiosGet.mockRejectedValue(err);
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(UpstreamUnavailableError);
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(/EAI_AGAIN/);
    });

    it('rethrows other 4xx axios errors unchanged', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(404));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(AxiosError);
    });

    it('rethrows non-axios errors', async () => {
      mockedAxiosGet.mockRejectedValue(new Error('network failure'));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow('network failure');
    });

    it('throws UpstreamUnavailableError on malformed body (missing headers)', async () => {
      mockedAxiosGet.mockResolvedValue({ data: '<html>503 service unavailable</html>' });
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(UpstreamUnavailableError);
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(/malformed/);
    });

    it('throws UpstreamUnavailableError on null data', async () => {
      mockedAxiosGet.mockResolvedValue({ data: null });
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(UpstreamUnavailableError);
    });

    it('throws NoDataError when resultMessage is "no data"', async () => {
      mockedAxiosGet.mockResolvedValue({
        data: { headers: { resultCode: 'F', resultMessage: 'no data' }, body: {} },
      });
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(NoDataError);
    });
  });

  describe('requestDeviceStatus', () => {
    it('asks the device to report', async () => {
      mockedAxiosGet.mockResolvedValue({ data: { headers: { resultCode: 'S100', resultMessage: 'control success' }, body: {} } });
      await client.requestDeviceStatus(DEVICE_ID);
      expect(mockedAxiosGet.mock.calls[0][0]).toBe(`https://us.api.winix-iot.com/common/event/reqsttus/devices/${DEVICE_ID}`);
    });

    it('throws when Winix does not know the device', async () => {
      mockedAxiosGet.mockResolvedValue({ data: { headers: { resultCode: 'F', resultMessage: 'device not registered' }, body: {} } });
      await expect(client.requestDeviceStatus(DEVICE_ID)).rejects.toThrow('device not registered');
    });

    it('throws RateLimitError on 429', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(429, { 'retry-after': '600' }));
      await expect(client.requestDeviceStatus(DEVICE_ID)).rejects.toMatchObject({ name: 'RateLimitError', retryAfterMs: 600000 });
    });
  });

  describe('setPower', () => {
    it('succeeds on 200', async () => {
      mockedAxiosGet.mockResolvedValue(mockSetResponse);
      const result = await client.setPower(DEVICE_ID, '1' as any);
      expect(result).toBe('1');
    });

    it('throws RateLimitError on 403', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(403));
      await expect(client.setPower(DEVICE_ID, '1' as any)).rejects.toThrow(RateLimitError);
    });
  });

  describe('RateLimitError.retryAfterMs', () => {
    it('carries the Retry-After header in milliseconds', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(429, { 'retry-after': '600' }));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toMatchObject({ retryAfterMs: 600_000 });
    });

    it('carries it on control writes too', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(429, { 'retry-after': '600' }));
      await expect(client.setPower(DEVICE_ID, Power.On)).rejects.toMatchObject({ retryAfterMs: 600_000 });
    });

    it('is undefined when Retry-After is missing', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(429));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toMatchObject({ retryAfterMs: undefined });
    });

    it('is undefined when Retry-After is not a number of seconds', async () => {
      mockedAxiosGet.mockRejectedValue(createAxiosError(429, { 'retry-after': 'Wed, 16 Dec 2026 19:00:00 GMT' }));
      await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toMatchObject({ retryAfterMs: undefined });
    });
  });

  it('keeps sending requests after a RateLimitError', async () => {
    mockedAxiosGet.mockRejectedValueOnce(createAxiosError(429, { 'retry-after': '600' }));
    await expect(client.getDeviceStatus(DEVICE_ID)).rejects.toThrow(RateLimitError);

    mockedAxiosGet.mockResolvedValue(mockStatusResponse);
    const status = await client.getDeviceStatus(DEVICE_ID);
    expect(status.power).toBe('1');
  });
});
