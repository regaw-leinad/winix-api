import { describe, it, expect, vi } from 'vitest';
import { WinixEvent, WinixEventStream, WinixMqttClient, WinixMqttConnect } from '../src';
import { DEVICE_ID, DISCONNECTED, IDENTITY_ID, STATUS } from './fixtures/events';

type Listener = (...args: never[]) => void;

class FakeMqttClient implements WinixMqttClient {
  readonly listeners = new Map<string, Listener>();
  readonly subscribeAsync = vi.fn(async (topics: string[]) => topics.map(topic => ({ topic, qos: 0 })));
  readonly endAsync = vi.fn(async () => undefined);

  on(event: string, listener: Listener) {
    this.listeners.set(event, listener);
    return this;
  }

  fire(event: string, ...args: unknown[]) {
    (this.listeners.get(event) as (...a: unknown[]) => void)(...args);
  }
}

function setup(clients: FakeMqttClient[] = [new FakeMqttClient()]) {
  const account = {
    getIdentityId: () => IDENTITY_ID,
    getAwsCredentials: vi.fn(async () => ({
      accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', sessionToken: 'token', expiresAt: 0,
    })),
  };
  const queue = [...clients];
  const connect = vi.fn<WinixMqttConnect>(async () => queue.shift()!);
  const stream = new WinixEventStream(account, { clientInstanceId: 'install-1', connect });
  const events: WinixEvent[] = [];
  stream.on('event', event => events.push(event));
  return { stream, account, connect, client: clients[0], events };
}

describe('WinixEventStream', () => {
  it('requires a client instance id', () => {
    const account = { getIdentityId: () => IDENTITY_ID, getAwsCredentials: vi.fn() };
    expect(() => new WinixEventStream(account, { clientInstanceId: '' })).toThrow('clientInstanceId');
  });

  it('connects to the broker as the account, without the library reconnecting on its own', async () => {
    const { stream, connect } = setup();
    await stream.connect();

    const [url, options] = connect.mock.calls[0];
    expect(url).toContain('wss://aw8th5c7y0s10-ats.iot.us-east-1.amazonaws.com/mqtt?');
    expect(url).toContain('X-Amz-Credential=AKIDEXAMPLE%2F');
    expect(options).toEqual({
      clientId: `${IDENTITY_ID}/os/android/ids/install-1`,
      protocolVersion: 4,
      clean: true,
      reconnectPeriod: 0,
      keepalive: 30,
      connectTimeout: 15000,
    });
    expect(stream.connected).toBe(true);
  });

  it('subscribes to the account\'s status and presence topics', async () => {
    const { stream, client } = setup();
    await stream.connect();

    expect(client.subscribeAsync).toHaveBeenCalledWith([
      `users/${IDENTITY_ID}/Winix/Event/+/+/+`,
      `users/${IDENTITY_ID}/Winix/Conn/AwsEventsPresence/+/+`,
    ], { qos: 0 });
  });

  it('emits parsed events and skips messages it cannot parse', async () => {
    const { stream, client, events } = setup();
    await stream.connect();

    client.fire('message', STATUS.topic, Buffer.from(STATUS.payload));
    client.fire('message', STATUS.topic, Buffer.from('not json'));
    client.fire('message', DISCONNECTED.topic, Buffer.from(DISCONNECTED.payload));

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: 'attributes', deviceId: DEVICE_ID, apiNo: 'A210' });
    expect(events[1]).toMatchObject({ type: 'presence', deviceId: DEVICE_ID, connected: false });
  });

  it('emits close with the last error when the connection drops', async () => {
    const { stream, client } = setup();
    const closed = vi.fn();
    stream.on('close', closed);
    await stream.connect();

    const error = new Error('socket hang up');
    client.fire('error', error);
    client.fire('close');

    expect(closed).toHaveBeenCalledExactlyOnceWith(error);
    expect(stream.connected).toBe(false);
  });

  it('connects again with fresh credentials after a drop', async () => {
    const { stream, account, connect, client } = setup([new FakeMqttClient(), new FakeMqttClient()]);
    await stream.connect();
    client.fire('close');
    await stream.connect();

    expect(account.getAwsCredentials).toHaveBeenCalledTimes(2);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(stream.connected).toBe(true);
  });

  it('does nothing when asked to connect while connected', async () => {
    const { stream, connect } = setup();
    await stream.connect();
    await stream.connect();

    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('closes without emitting close', async () => {
    const { stream, client } = setup();
    const closed = vi.fn();
    stream.on('close', closed);
    await stream.connect();

    await stream.close();
    client.fire('close');

    expect(client.endAsync).toHaveBeenCalledWith(true);
    expect(closed).not.toHaveBeenCalled();
    expect(stream.connected).toBe(false);
  });

  it('fails and hangs up when the broker refuses a subscription', async () => {
    const { stream, client } = setup();
    client.subscribeAsync.mockResolvedValueOnce([{ topic: 'a', qos: 0 }, { topic: 'b', qos: 128 }]);

    await expect(stream.connect()).rejects.toThrow('refused');
    expect(client.endAsync).toHaveBeenCalledWith(true);
    expect(stream.connected).toBe(false);
  });

  it('fails when the connection cannot be opened', async () => {
    const { stream, connect } = setup();
    connect.mockRejectedValueOnce(new Error('connack timeout'));

    await expect(stream.connect()).rejects.toThrow('connack timeout');
    expect(stream.connected).toBe(false);
  });
});
