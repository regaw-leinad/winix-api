import { EventEmitter } from 'events';
import { connectAsync } from 'mqtt';
import { WinixAwsCredentials } from '../account/winix-aws-credentials';
import { signIotWebsocketUrl } from './iot-url';
import { eventTopics, parseWinixEvent, WinixEvent } from './winix-event';

const DEFAULT_KEEPALIVE_SECONDS = 30;
const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const SUBSCRIPTION_REFUSED = 128;

export interface WinixEventAccount {
  getIdentityId(): string;
  getAwsCredentials(): Promise<WinixAwsCredentials>;
}

export interface WinixMqttOptions {
  clientId: string;
  protocolVersion: 4;
  clean: boolean;
  reconnectPeriod: number;
  keepalive: number;
  connectTimeout: number;
}

export interface WinixMqttClient {
  on(event: 'message', listener: (topic: string, payload: Buffer) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  subscribeAsync(topics: string[], options: { qos: 0 }): Promise<{ topic: string; qos: number }[]>;
  endAsync(force?: boolean): Promise<void>;
}

export type WinixMqttConnect = (url: string, options: WinixMqttOptions) => Promise<WinixMqttClient>;

export interface WinixEventStreamOptions {
  /** Unique per install: two connections with the same value kick each other off. */
  clientInstanceId: string;
  keepaliveSeconds?: number;
  connectTimeoutMs?: number;
  connect?: WinixMqttConnect;
}

type EventListener = (event: WinixEvent) => void;
type CloseListener = (error?: Error) => void;

// Declared here rather than with EventEmitter's type parameter, which older @types/node don't have.
export interface WinixEventStream {
  on(event: 'event', listener: EventListener): this;
  on(event: 'close', listener: CloseListener): this;
  once(event: 'event', listener: EventListener): this;
  once(event: 'close', listener: CloseListener): this;
  off(event: 'event', listener: EventListener): this;
  off(event: 'close', listener: CloseListener): this;
}

/** Does not reconnect or replay missed messages. Call connect() again after a close. */
export class WinixEventStream extends EventEmitter {
  private readonly connectMqtt: WinixMqttConnect;
  private client?: WinixMqttClient;
  private lastError?: Error;

  constructor(private readonly account: WinixEventAccount, private readonly options: WinixEventStreamOptions) {
    super();
    if (!options.clientInstanceId) {
      throw new Error('WinixEventStream requires a non-empty clientInstanceId');
    }
    this.connectMqtt = options.connect ?? ((url, mqttOptions) => connectAsync(url, mqttOptions) as Promise<WinixMqttClient>);
  }

  get connected(): boolean {
    return this.client !== undefined;
  }

  async connect(): Promise<void> {
    if (this.client) {
      return;
    }

    const credentials = await this.account.getAwsCredentials();
    const identityId = this.account.getIdentityId();
    const client = await this.connectMqtt(signIotWebsocketUrl(credentials), {
      // Same shape as the Winix app's client id.
      clientId: `${identityId}/os/android/ids/${this.options.clientInstanceId}`,
      protocolVersion: 4,
      clean: true,
      reconnectPeriod: 0,
      keepalive: this.options.keepaliveSeconds ?? DEFAULT_KEEPALIVE_SECONDS,
      connectTimeout: this.options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
    });

    this.lastError = undefined;
    this.client = client;
    client.on('message', (topic, payload) => this.handleMessage(topic, payload));
    client.on('error', (error) => {
      this.lastError = error;
    });
    client.on('close', () => this.handleClose(client));

    try {
      const granted = await client.subscribeAsync(eventTopics(identityId), { qos: 0 });
      const refused = granted.filter(grant => grant.qos === SUBSCRIPTION_REFUSED);
      if (refused.length > 0) {
        throw new Error('Winix broker refused the event subscription');
      }
    } catch (e) {
      this.client = undefined;
      await client.endAsync(true).catch(() => undefined);
      throw e;
    }
  }

  async close(): Promise<void> {
    const client = this.client;
    if (!client) {
      return;
    }
    this.client = undefined;
    await client.endAsync(true);
  }

  private handleMessage(topic: string, payload: Buffer): void {
    const event = parseWinixEvent(topic, payload.toString());
    if (event) {
      this.emit('event', event);
    }
  }

  private handleClose(client: WinixMqttClient): void {
    if (this.client !== client) {
      return;
    }
    this.client = undefined;
    this.emit('close', this.lastError);
  }
}
