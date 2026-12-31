import { connectAsync } from 'mqtt';
import type { WinixMqttConnect } from './winix-event-stream';

// Without the third argument, a connection the server closes before it is up never settles.
export const connectMqtt: WinixMqttConnect = (url, options) => connectAsync(url, options, false);
