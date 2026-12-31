import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import http from 'node:http';
import net, { AddressInfo } from 'node:net';
import { Duplex } from 'node:stream';
import { connectMqtt } from '../src/events/mqtt-connect';
import { WinixMqttOptions } from '../src';

const OPTIONS: WinixMqttOptions = {
  clientId: 'client-1', protocolVersion: 4, clean: true, reconnectPeriod: 0, keepalive: 30, connectTimeout: 300,
};
const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CONNACK = Buffer.from([0x82, 0x04, 0x20, 0x02, 0x00, 0x00]);

type Upgrade = (request: http.IncomingMessage, socket: Duplex) => void;

const refuse: Upgrade = (_request, socket) => socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');

const accept = (request: http.IncomingMessage, socket: Duplex) => {
  const key = createHash('sha1').update(request.headers['sec-websocket-key'] + WEBSOCKET_GUID).digest('base64');
  socket.write([
    'HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${key}`, 'Sec-WebSocket-Protocol: mqtt', '', '',
  ].join('\r\n'));
};

const acceptThenDrop: Upgrade = (request, socket) => {
  accept(request, socket);
  socket.end();
};

const acceptAndStaySilent: Upgrade = accept;

const acceptAndAcknowledge: Upgrade = (request, socket) => {
  accept(request, socket);
  socket.once('data', () => socket.write(CONNACK));
};

describe('connectMqtt', () => {
  const servers: net.Server[] = [];

  const serve = async (upgrade: Upgrade): Promise<string> => {
    const server = http.createServer().on('upgrade', upgrade);
    servers.push(server);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/mqtt`;
  };

  afterEach(() => {
    servers.splice(0).forEach(server => {
      (server as http.Server).closeAllConnections();
      server.close();
    });
  });

  const settled = (attempt: Promise<unknown>) => Promise.race([
    attempt.then(() => 'connected', (error: Error) => `rejected: ${error.message}`),
    new Promise(resolve => setTimeout(() => resolve('never settled'), 2000)),
  ]);

  it('connects to a broker that acknowledges', async () => {
    const client = await connectMqtt(await serve(acceptAndAcknowledge), OPTIONS);

    await client.endAsync(true);
  });

  it('fails when the server refuses the handshake', async () => {
    expect(await settled(connectMqtt(await serve(refuse), OPTIONS))).toMatch(/^rejected: /);
  });

  it('fails when the server drops the connection before acknowledging', async () => {
    expect(await settled(connectMqtt(await serve(acceptThenDrop), OPTIONS))).toMatch(/^rejected: /);
  });

  it('fails when the server never acknowledges', async () => {
    expect(await settled(connectMqtt(await serve(acceptAndStaySilent), OPTIONS))).toBe('rejected: connack timeout');
  });
});
