import {
  Airflow, AirQuality, Attribute, AttributeValue, Brightness, ChildLock,
  DeviceCapabilities, DeviceStatus, Mode, Plasmawave, PollutionLamp, Power, Timer, UV,
} from './device';
import { DeviceApiResponse, SetAttributeResponse, StatusAttributes, StatusResponse } from './response';
import { getErrorMessage, isResponseError, NoDataError, RateLimitError, UpstreamUnavailableError } from './error';
import { AxiosResponse, isAxiosError } from 'axios';
import { httpGet } from './http';
import { parseStatusAttributes } from './status';

export class WinixClient {
  constructor(private readonly identityId: string) {
    if (!identityId) {
      throw new Error('WinixClient requires a non-empty identityId');
    }
  }

  // Power

  async getPower(deviceId: string): Promise<Power> {
    return await this.getDeviceAttribute(deviceId, Attribute.Power) as Power;
  }

  async setPower(deviceId: string, value: Power): Promise<Power> {
    return await this.setDeviceAttribute(deviceId, Attribute.Power, value) as Power;
  }

  // Mode

  async getMode(deviceId: string): Promise<Mode> {
    return await this.getDeviceAttribute(deviceId, Attribute.Mode) as Mode;
  }

  async setMode(deviceId: string, value: Mode): Promise<Mode> {
    return await this.setDeviceAttribute(deviceId, Attribute.Mode, value) as Mode;
  }

  // Airflow

  async getAirflow(deviceId: string): Promise<Airflow> {
    return await this.getDeviceAttribute(deviceId, Attribute.Airflow) as Airflow;
  }

  async setAirflow(deviceId: string, value: Airflow): Promise<Airflow> {
    return await this.setDeviceAttribute(deviceId, Attribute.Airflow, value) as Airflow;
  }

  // Air Quality

  async getAirQuality(deviceId: string): Promise<AirQuality> {
    return await this.getDeviceAttribute(deviceId, Attribute.AirQuality) as AirQuality;
  }

  // Plasmawave

  async getPlasmawave(deviceId: string): Promise<Plasmawave> {
    return await this.getDeviceAttribute(deviceId, Attribute.Plasmawave) as Plasmawave;
  }

  async setPlasmawave(deviceId: string, value: Plasmawave): Promise<Plasmawave> {
    return await this.setDeviceAttribute(deviceId, Attribute.Plasmawave, value) as Plasmawave;
  }

  // Child Lock

  async getChildLock(deviceId: string): Promise<ChildLock> {
    return await this.getDeviceAttribute(deviceId, Attribute.ChildLock) as ChildLock;
  }

  async setChildLock(deviceId: string, value: ChildLock): Promise<ChildLock> {
    return await this.setDeviceAttribute(deviceId, Attribute.ChildLock, value) as ChildLock;
  }

  // Pollution Lamp

  async getPollutionLamp(deviceId: string): Promise<PollutionLamp> {
    return await this.getDeviceAttribute(deviceId, Attribute.PollutionLamp) as PollutionLamp;
  }

  async setPollutionLamp(deviceId: string, value: PollutionLamp): Promise<PollutionLamp> {
    return await this.setDeviceAttribute(deviceId, Attribute.PollutionLamp, value) as PollutionLamp;
  }

  // UV

  async getUV(deviceId: string): Promise<UV> {
    return await this.getDeviceAttribute(deviceId, Attribute.UV) as UV;
  }

  async setUV(deviceId: string, value: UV): Promise<UV> {
    return await this.setDeviceAttribute(deviceId, Attribute.UV, value) as UV;
  }

  // Brightness

  async getBrightness(deviceId: string): Promise<Brightness> {
    return await this.getDeviceAttribute(deviceId, Attribute.Brightness) as Brightness;
  }

  async setBrightness(deviceId: string, value: Brightness): Promise<Brightness> {
    return await this.setDeviceAttribute(deviceId, Attribute.Brightness, value) as Brightness;
  }

  // Timer

  async getTimer(deviceId: string): Promise<Timer> {
    return await this.getDeviceAttribute(deviceId, Attribute.Timer) as Timer;
  }

  async setTimer(deviceId: string, value: Timer): Promise<Timer> {
    return await this.setDeviceAttribute(deviceId, Attribute.Timer, value) as Timer;
  }

  // Sensors

  async getAmbientLight(deviceId: string): Promise<number> {
    return this.getNumericAttribute(deviceId, Attribute.AmbientLight);
  }

  async getPM25(deviceId: string): Promise<number> {
    return this.getNumericAttribute(deviceId, Attribute.PM25);
  }

  async getAirQValue(deviceId: string): Promise<number> {
    return this.getNumericAttribute(deviceId, Attribute.AirQValue, parseFloat);
  }

  async getFilterHours(deviceId: string): Promise<number> {
    return this.getNumericAttribute(deviceId, Attribute.FilterHours);
  }

  // Device Status & Capabilities

  async getDeviceStatus(deviceId: string): Promise<DeviceStatus> {
    const attributes: StatusAttributes = await this.getDeviceStatusAttributes(deviceId);

    const status: DeviceStatus = {
      power: attributes[Attribute.Power] as Power,
      mode: attributes[Attribute.Mode] as Mode,
      airflow: attributes[Attribute.Airflow] as Airflow,
      filterHours: parseInt(attributes[Attribute.FilterHours], 10),
      attributes: { ...attributes },
      ...parseStatusAttributes(attributes),
    };

    return status;
  }

  /** The reply arrives as a WinixEventStream event. Success only means Winix accepted the request. */
  async requestDeviceStatus(deviceId: string): Promise<void> {
    const { headers } = await this.request<DeviceApiResponse<unknown>>(this.getRequestStatusUrl(deviceId));

    if (isResponseError(headers.resultMessage)) {
      throw new Error(getErrorMessage(headers.resultMessage));
    }
  }

  async getDeviceCapabilities(deviceId: string, modelName?: string): Promise<DeviceCapabilities> {
    const attributes: StatusAttributes = await this.getDeviceStatusAttributes(deviceId);
    return new DeviceCapabilities(modelName ?? 'Unknown', Object.keys(attributes));
  }

  async getRawAttributes(deviceId: string): Promise<StatusAttributes> {
    return await this.getDeviceStatusAttributes(deviceId);
  }

  // Private helpers

  private async getNumericAttribute(
    deviceId: string,
    attribute: Attribute,
    parser: (value: string) => number = (v) => parseInt(v, 10),
  ): Promise<number> {
    const rawValue: string = await this.getDeviceAttribute(deviceId, attribute);

    if (!rawValue || isEmpty(rawValue)) {
      return -1;
    }

    return parser(rawValue);
  }

  private async getDeviceStatusAttributes(deviceId: string): Promise<StatusAttributes> {
    const { headers, body } = await this.request<StatusResponse>(this.getDeviceStatusUrl(deviceId));

    if (headers.resultMessage === 'no data' || !body || isEmpty(body) || isEmpty(body.data)) {
      throw new NoDataError();
    }

    if (isResponseError(headers.resultMessage)) {
      throw new Error(getErrorMessage(headers.resultMessage));
    }

    return body.data[0].attributes;
  }

  private async getDeviceAttribute(deviceId: string, attribute: Attribute): Promise<AttributeValue> {
    const attributes: StatusAttributes = await this.getDeviceStatusAttributes(deviceId);
    return attributes[attribute];
  }

  private async setDeviceAttribute(deviceId: string, attribute: Attribute, value: AttributeValue): Promise<AttributeValue> {
    const { headers } = await this.request<SetAttributeResponse>(this.getSetAttributeUrl(deviceId, attribute, value));

    if (isResponseError(headers.resultMessage)) {
      throw new Error(getErrorMessage(headers.resultMessage));
    }

    return value;
  }

  private async request<T extends DeviceApiResponse<unknown>>(url: string): Promise<T> {
    let result: AxiosResponse<T>;
    try {
      result = await httpGet<T>(url);
    } catch (e: unknown) {
      throw toWinixError(e);
    }

    if (typeof result.data?.headers?.resultMessage !== 'string') {
      throw new UpstreamUnavailableError('malformed response (missing headers.resultMessage)');
    }

    return result.data;
  }

  private getDeviceStatusUrl(deviceId: string): string {
    return `https://us.api.winix-iot.com/common/event/sttus/devices/${deviceId}`;
  }

  private getRequestStatusUrl(deviceId: string): string {
    return `https://us.api.winix-iot.com/common/event/reqsttus/devices/${deviceId}`;
  }

  private getSetAttributeUrl(deviceId: string, attribute: Attribute, value: AttributeValue): string {
    return `https://us.api.winix-iot.com/common/control/devices/${deviceId}/${this.identityId}/${attribute}:${value}`;
  }
}

const isEmpty = (data: object | string): boolean => Object.keys(data).length === 0;

function toWinixError(e: unknown): unknown {
  if (!isAxiosError(e)) {
    return e;
  }
  if (e.response?.status === 403 || e.response?.status === 429) {
    return new RateLimitError(parseRetryAfterMs(e.response.headers['retry-after']));
  }
  if (!e.response) {
    return new UpstreamUnavailableError(e.code ?? e.message);
  }
  if (e.response.status >= 500) {
    return new UpstreamUnavailableError(`HTTP ${e.response.status}`);
  }
  return e;
}

function parseRetryAfterMs(value: unknown): number | undefined {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}
