import {
  Airflow, AirQuality, Attribute, Brightness, ChildLock, DeviceStatus, Mode, Plasmawave, PollutionLamp, Power, Timer, UV,
} from './device';

const AirQualityValues = new Set<string>([AirQuality.Good, AirQuality.Fair, AirQuality.Poor]);

type Parser<K extends keyof DeviceStatus> = (value: string) => DeviceStatus[K];
type Field<K extends keyof DeviceStatus = keyof DeviceStatus> = [code: Attribute, key: K, parse: Parser<K>];

const field = <K extends keyof DeviceStatus>(code: Attribute, key: K, parse: Parser<K>): Field => [code, key, parse] as Field;
const as = <T extends string>() => (value: string): T => value as T;
const int = (value: string): number => parseInt(value, 10);

const FIELDS: Field[] = [
  field(Attribute.Power, 'power', as<Power>()),
  field(Attribute.Mode, 'mode', as<Mode>()),
  field(Attribute.Airflow, 'airflow', as<Airflow>()),
  field(Attribute.FilterHours, 'filterHours', int),
  field(Attribute.AQI, 'aqi', as<string>()),
  field(Attribute.AirQuality, 'airQuality', parseAirQuality),
  field(Attribute.Plasmawave, 'plasmawave', as<Plasmawave>()),
  field(Attribute.AmbientLight, 'ambientLight', int),
  field(Attribute.ChildLock, 'childLock', as<ChildLock>()),
  field(Attribute.PollutionLamp, 'pollutionLamp', as<PollutionLamp>()),
  field(Attribute.UV, 'uv', as<UV>()),
  field(Attribute.Brightness, 'brightness', as<Brightness>()),
  field(Attribute.Timer, 'timer', as<Timer>()),
  field(Attribute.FilterDoor, 'filterDoor', as<string>()),
  field(Attribute.FilterDetect, 'filterDetect', as<string>()),
  field(Attribute.PM25, 'pm25', int),
  field(Attribute.AirQValue, 'airQValue', parseFloat),
  field(Attribute.PM25Level, 'pm25Level', parseFloat),
  field(Attribute.AirPurificationIndex, 'airPurificationIndex', int),
  field(Attribute.FanRPM, 'fanRpm', int),
  field(Attribute.CO2, 'co2', int),
];

export function parseStatusAttributes(attributes: Record<string, string>): Partial<DeviceStatus> {
  const status: Partial<DeviceStatus> = { attributes: { ...attributes } };
  for (const [code, key, parse] of FIELDS) {
    const value = attributes[code];
    if (value !== undefined) {
      Object.assign(status, { [key]: parse(value) });
    }
  }
  return status;
}

function parseAirQuality(value: string): AirQuality {
  if (AirQualityValues.has(value)) {
    return value as AirQuality;
  }

  const quality = parseFloat(value);

  if (quality >= 2.1) {
    return AirQuality.Poor;
  } else if (quality >= 1.1) {
    return AirQuality.Fair;
  }

  return AirQuality.Good;
}
