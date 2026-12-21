# winix-api

[![npm](https://img.shields.io/npm/dt/winix-api)](https://www.npmjs.com/package/winix-api)

This library provides a TypeScript client for interacting with Winix devices. It includes classes for authenticating
with the Winix API (`WinixAuth`), managing a user account (`WinixAccount`), and interacting with Winix devices
(`WinixClient`).

## Installation

This library is a Node.js module. You can install it using npm:

```bash
npm install winix-api
```

or yarn:

```bash
yarn add winix-api
```

## Usage

### Authentication

The `WinixAuth` class is used for authenticating with the Winix API. You can use it to log in with a username and
password, or to refresh an existing session.

```typescript
import { WinixAuth, WinixAuthResponse } from 'winix-api';

// Log in with a username and password
const auth: WinixAuthResponse = await WinixAuth.login('<username>', '<password>');

// Refresh an existing session
const refreshedAuth: WinixAuthResponse = await WinixAuth.refresh('<refreshToken>', '<userId>');
```

### Managing a User Account

The `WinixAccount` class is used for managing a user account. You can use it to get a list of devices associated with
the account and to access the Cognito identity id needed for device control.

```typescript
import { WinixAccount, WinixExistingAuth } from 'winix-api';

// Create a WinixAccount from credentials
const account: WinixAccount = await WinixAccount.fromCredentials('<username>', '<password>');

// Create a WinixAccount from existing auth credentials
const existingAuth: WinixExistingAuth = {
  username: '<username>',
  userId: '<userId>',
  refreshToken: '<refreshToken>',
};
const accountFromExistingAuth: WinixAccount = await WinixAccount.fromExistingAuth(existingAuth);

// Get a list of devices associated with the account
const devices = await account.getDevices();

// Get the Cognito identity id (required to build a WinixClient)
const identityId = account.getIdentityId();

// Get Winix's model catalog: the attributes each model lists and their value labels
const modelGroups = await account.getModelCatalog();
```

### Interacting with a Device

`WinixClient` is an instance-based client. Construct it with the `identityId` resolved during account login. It
throws a `RateLimitError` when Winix rate limits a request, with `retryAfterMs` set from Winix's `Retry-After` header.
Winix allows about 10 status requests per device per 10 minutes and doesn't limit commands, so poll each device no
more often than every 90 seconds. After a `RateLimitError`, stop requesting that device's status until a little past
`retryAfterMs`, since requests during the block extend it.

```typescript
import { Airflow, AirQuality, Attribute, Mode, Plasmawave, Power, WinixClient } from 'winix-api';

const client = new WinixClient(account.getIdentityId());
const deviceId = 'ABCDEF012345_abcde01234';
```

#### Get and set the Power state

```typescript
const power: Power = await client.getPower(deviceId);
console.log('off?:', power === Power.Off);

// Set power on
await client.setPower(deviceId, Power.On);
```

#### Get and set the Mode

```typescript
const mode: Mode = await client.getMode(deviceId);
console.log('manual?:', mode === Mode.Manual);

// Set to auto
await client.setMode(deviceId, Mode.Auto);
```

#### Get and set the Airflow speed

```typescript
const airflow: Airflow = await client.getAirflow(deviceId);
console.log('turbo?:', airflow === Airflow.Turbo);

// Set to low
await client.setAirflow(deviceId, Airflow.Low);
```

#### Get the Air Quality

```typescript
const airQuality: AirQuality = await client.getAirQuality(deviceId);
console.log('quality:', airQuality);
```

#### Get and set the Plasmawave state

```typescript
const plasma: Plasmawave = await client.getPlasmawave(deviceId);
console.log('plasmawave on?:', plasma === Plasmawave.On);

// Set to off
await client.setPlasmawave(deviceId, Plasmawave.Off);
```

#### Get the full status

One request returns everything the device reports. `attributes` holds the raw Winix codes, so you can tell what a
model supports from what it sends.

```typescript
const status = await client.getDeviceStatus(deviceId);
console.log('power:', status.power, 'aqi:', status.aqi, 'pm2.5:', status.pm25);
console.log('has display light?:', Attribute.Brightness in status.attributes);
```

#### Get the Ambient Light

```typescript
const ambientLight: number = await client.getAmbientLight(deviceId);
console.log('ambientLight:', ambientLight);
```

### Listening for live events

`WinixEventStream` holds the same live connection the Winix app uses. Devices push a full status when a setting or the air quality level changes, and report when they come online or drop off. Small sensor drifts are not pushed.

```typescript
import { parseStatusAttributes, WinixEventApi, WinixEventStream } from 'winix-api';

const stream = new WinixEventStream(account, { clientInstanceId: '<a stable id unique to this install>' });

stream.on('event', (event) => {
  if (event.type === 'presence') {
    console.log(event.deviceId, event.connected ? 'online' : 'offline');
    return;
  }
  // Only a Status message carries every attribute. The others are partial.
  console.log(event.deviceId, event.apiNo === WinixEventApi.Status, parseStatusAttributes(event.attributes));
});
stream.on('close', (error) => console.log('connection closed', error));

await stream.connect();
```

The stream does not reconnect on its own and missed messages are not replayed. After `close`, call `connect()` again, then ask each device to report:

```typescript
// The reply arrives as an event. An unreachable device sends nothing.
await client.requestDeviceStatus(deviceId);
```
