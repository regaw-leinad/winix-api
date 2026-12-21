export enum WinixEventApi {
  Status = 'A210',
  Sensors = 'A220',
  Error = 'A230',
  Parameters = 'A240',
}

export interface WinixAttributesEvent {
  type: 'attributes';
  deviceId: string;
  productGroup: string;
  modelId: string;
  apiNo: string;
  attributes: Record<string, string>;
  rssi?: number;
  // The device's own clock, which drifts.
  sentAt?: number;
}

export interface WinixPresenceEvent {
  type: 'presence';
  deviceId: string;
  connected: boolean;
  timestamp?: number;
  disconnectReason?: string;
}

export type WinixEvent = WinixAttributesEvent | WinixPresenceEvent;

export const eventTopics = (identityId: string): string[] => [
  `users/${identityId}/Winix/Event/+/+/+`,
  `users/${identityId}/Winix/Conn/AwsEventsPresence/+/+`,
];

interface AttributesPayload {
  header?: { sndDate?: string };
  values?: { apiNo?: string; rssi?: string; attributes?: Record<string, string> };
}

interface PresencePayload {
  eventType?: string;
  timestamp?: number;
  disconnectReason?: string;
}

export function parseWinixEvent(topic: string, payload: string): WinixEvent | undefined {
  // users/<identityId>/Winix/<Event|Conn>/<a>/<b>/<deviceId>
  const levels = topic.split('/');
  if (levels.length !== 7 || levels[0] !== 'users' || levels[2] !== 'Winix') {
    return undefined;
  }

  let body: unknown;
  try {
    body = JSON.parse(payload);
  } catch {
    return undefined;
  }
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }

  const [, , , kind, first, second, deviceId] = levels;
  if (kind === 'Event') {
    return parseAttributes(body, first, second, deviceId);
  }
  if (kind === 'Conn' && first === 'AwsEventsPresence') {
    return parsePresence(body, second, deviceId);
  }
  return undefined;
}

function parseAttributes(
  body: AttributesPayload,
  productGroup: string,
  modelId: string,
  deviceId: string,
): WinixAttributesEvent | undefined {
  const values = body.values;
  if (!values?.apiNo || typeof values.attributes !== 'object' || values.attributes === null) {
    return undefined;
  }

  const event: WinixAttributesEvent = {
    type: 'attributes',
    deviceId,
    productGroup,
    modelId,
    apiNo: values.apiNo,
    attributes: { ...values.attributes },
  };

  const rssi = parseInt(values.rssi ?? '', 10);
  if (!Number.isNaN(rssi)) {
    event.rssi = rssi;
  }
  const sentAt = parseSendDate(body.header?.sndDate);
  if (sentAt !== undefined) {
    event.sentAt = sentAt;
  }
  return event;
}

function parsePresence(body: PresencePayload, state: string, deviceId: string): WinixPresenceEvent | undefined {
  if (state !== 'connected' && state !== 'disconnected') {
    return undefined;
  }

  const event: WinixPresenceEvent = { type: 'presence', deviceId, connected: state === 'connected' };
  if (typeof body.timestamp === 'number') {
    event.timestamp = body.timestamp;
  }
  if (typeof body.disconnectReason === 'string') {
    event.disconnectReason = body.disconnectReason;
  }
  return event;
}

// yyyyMMddHHmmssSSS in UTC
function parseSendDate(value: string | undefined): number | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{3})$/.exec(value ?? '');
  if (!match) {
    return undefined;
  }
  const [year, month, day, hour, minute, second, millis] = match.slice(1).map(Number);
  return Date.UTC(year, month - 1, day, hour, minute, second, millis);
}
