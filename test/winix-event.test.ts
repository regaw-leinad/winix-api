import { describe, it, expect } from 'vitest';
import { parseStatusAttributes, parseWinixEvent, WinixEventApi } from '../src';
import {
  CONNECTED, DEVICE_ID, DISCONNECTED, ERROR, IDENTITY_ID, PARAMETERS, SENSORS, STATUS, STATUS_OFF,
} from './fixtures/events';

describe('parseWinixEvent', () => {
  it('parses a full status', () => {
    expect(parseWinixEvent(STATUS.topic, STATUS.payload)).toEqual({
      type: 'attributes',
      deviceId: DEVICE_ID,
      productGroup: 'Air01',
      modelId: 'C545',
      apiNo: WinixEventApi.Status,
      attributes: { A02: '1', A03: '02', A04: '01', A05: '01', A07: '1', A21: '2827', S07: '01', S08: '141', S14: '45' },
      rssi: -46,
      sentAt: Date.UTC(2026, 11, 21, 22, 38, 5, 700),
    });
  });

  it('parses a sensor report as a partial set of attributes', () => {
    expect(parseWinixEvent(SENSORS.topic, SENSORS.payload)).toMatchObject({
      apiNo: WinixEventApi.Sensors,
      attributes: { S07: '1.0', S08: '104', S14: '26' },
      rssi: -43,
    });
  });

  it('parses error and parameter reports, which carry no rssi', () => {
    const error = parseWinixEvent(ERROR.topic, ERROR.payload);
    expect(error).toMatchObject({ apiNo: WinixEventApi.Error, attributes: { E01: '00' } });
    expect(error).not.toHaveProperty('rssi');

    expect(parseWinixEvent(PARAMETERS.topic, PARAMETERS.payload)).toMatchObject({
      apiNo: WinixEventApi.Parameters,
      attributes: { V01: '5595', V02: '1.3.0', P01: '6480', P04: '60' },
    });
  });

  it('parses a device dropping off', () => {
    expect(parseWinixEvent(DISCONNECTED.topic, DISCONNECTED.payload)).toEqual({
      type: 'presence',
      deviceId: DEVICE_ID,
      connected: false,
      timestamp: 1797894351601,
      disconnectReason: 'MQTT_KEEP_ALIVE_TIMEOUT',
    });
  });

  it('parses a device coming online', () => {
    expect(parseWinixEvent(CONNECTED.topic, CONNECTED.payload)).toEqual({
      type: 'presence',
      deviceId: DEVICE_ID,
      connected: true,
      timestamp: 1797894389470,
    });
  });

  it.each([
    ['a topic outside the account channel', 'something/else', STATUS.payload],
    ['an unknown channel', `users/${IDENTITY_ID}/Winix/Other/Air01/C545/${DEVICE_ID}`, STATUS.payload],
    ['an unknown presence state', `users/${IDENTITY_ID}/Winix/Conn/AwsEventsPresence/paused/${DEVICE_ID}`, DISCONNECTED.payload],
    ['a payload that is not JSON', STATUS.topic, 'not json'],
    ['a payload that is not an object', STATUS.topic, '"text"'],
    ['an event with no attributes', STATUS.topic, JSON.stringify({ values: { apiNo: 'A210' } })],
  ])('ignores %s', (_name, topic, payload) => {
    expect(parseWinixEvent(topic, payload)).toBeUndefined();
  });

  it('leaves sentAt out when the send date is malformed', () => {
    const payload = JSON.stringify({ header: { sndDate: 'soon' }, values: { apiNo: 'A210', attributes: { A02: '1' } } });
    expect(parseWinixEvent(STATUS.topic, payload)).not.toHaveProperty('sentAt');
  });
});

describe('parseStatusAttributes', () => {
  it('names every field of a full status', () => {
    const attributes = JSON.parse(STATUS_OFF.payload).values.attributes;
    expect(parseStatusAttributes(attributes)).toEqual({
      attributes,
      power: '0', mode: '01', airflow: '00', filterHours: 2827,
      aqi: '01', airQuality: '01', plasmawave: '0', airQValue: 0, ambientLight: 114,
    });
  });

  it('sets only the fields a sensor report carries', () => {
    const attributes = { S07: '1.0', S08: '104', S14: '26' };
    expect(parseStatusAttributes(attributes)).toEqual({ attributes, airQuality: '01', airQValue: 104, ambientLight: 26 });
  });

  it('names nothing in a parameter report', () => {
    const attributes = { V01: '5595', V02: '1.3.0', P01: '6480', P04: '60' };
    expect(parseStatusAttributes(attributes)).toEqual({ attributes });
  });
});
