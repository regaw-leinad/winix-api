// Messages captured from three C545s on 2026-12-21, with ids replaced.
export const IDENTITY_ID = 'us-east-1:00000000-0000-0000-0000-000000000000';
export const DEVICE_ID = 'AABBCCDDEEFF_abcde01234';

const eventTopic = `users/${IDENTITY_ID}/Winix/Event/Air01/C545/${DEVICE_ID}`;
const presenceTopic = (state: string) => `users/${IDENTITY_ID}/Winix/Conn/AwsEventsPresence/${state}/${DEVICE_ID}`;

const event = (sndDate: string, values: Record<string, unknown>) => ({
  topic: eventTopic,
  payload: JSON.stringify({
    header: { deviceId: DEVICE_ID, sndDate },
    values: { deviceGroup: 'Air01', modelId: 'C545', ...values },
  }),
});

export const STATUS = event('20261221223805700', {
  apiNo: 'A210', apiGroup: '001', rssi: '-46',
  attributes: { A02: '1', A03: '02', A04: '01', A05: '01', A07: '1', A21: '2827', S07: '01', S08: '141', S14: '45' },
});

export const STATUS_OFF = event('20261221230630970', {
  apiNo: 'A210', apiGroup: '001', rssi: '-50',
  attributes: { A02: '0', A03: '01', A04: '00', A05: '01', A07: '0', A21: '2827', S07: '01', S08: '0', S14: '114' },
});

export const SENSORS = event('20261221223419410', {
  apiNo: 'A220', apiGroup: '002', rssi: '-43',
  attributes: { S07: '1.0', S08: '104', S14: '26' },
});

export const ERROR = event('20261221230630830', {
  apiNo: 'A230', apiGroup: '003',
  attributes: { E01: '00' },
});

export const PARAMETERS = event('20261221230630970', {
  apiNo: 'A240', apiGroup: '004',
  attributes: { V01: '5595', V02: '1.3.0', P01: '6480', P04: '60' },
});

export const DISCONNECTED = {
  topic: presenceTopic('disconnected'),
  payload: JSON.stringify({
    eventType: 'disconnected',
    timestamp: 1797894351601,
    sessionIdentifier: '11111111-1111-1111-1111-111111111111',
    clientInitiatedDisconnect: false,
    disconnectReason: 'MQTT_KEEP_ALIVE_TIMEOUT',
  }),
};

export const CONNECTED = {
  topic: presenceTopic('connected'),
  payload: JSON.stringify({
    eventType: 'connected',
    timestamp: 1797894389470,
    sessionIdentifier: '22222222-2222-2222-2222-222222222222',
  }),
};
