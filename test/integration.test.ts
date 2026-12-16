import { describe, it, expect, beforeAll } from 'vitest';
import { WinixAccount, WinixClient, WinixDevice, DeviceStatus, Power, Mode, Airflow } from '../src';

const USERNAME = process.env.WINIX_USERNAME;
const PASSWORD = process.env.WINIX_PASSWORD;
const DEVICE_ID = process.env.WINIX_DEVICE_ID;

const hasCredentials = USERNAME && PASSWORD;
const hasDevice = hasCredentials && DEVICE_ID;

// Winix allows about 12 requests per device per 10 minutes. Spacing every request
// to the test device a minute apart keeps the suite under that.
const REQUEST_SPACING_MS = 60_000;
const MAX_STATUS_POLLS = 3;
const STEP_TIMEOUT_MS = (MAX_STATUS_POLLS + 2) * REQUEST_SPACING_MS;

let lastRequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function paced<T>(request: () => Promise<T>): Promise<T> {
  await sleep(Math.max(0, lastRequestAt + REQUEST_SPACING_MS - Date.now()));
  lastRequestAt = Date.now();
  return request();
}

// The device reports its state to the status API on its own cadence, so a
// command is not reflected immediately. Poll until the commanded state appears.
async function waitForStatus(
  client: WinixClient,
  deviceId: string,
  predicate: (s: DeviceStatus) => boolean,
): Promise<DeviceStatus> {
  let status = await paced(() => client.getDeviceStatus(deviceId));
  for (let poll = 1; poll < MAX_STATUS_POLLS && !predicate(status); poll++) {
    status = await paced(() => client.getDeviceStatus(deviceId));
  }
  return status;
}

describe.runIf(hasCredentials)('winix api integration', () => {
  let account: WinixAccount;
  let client: WinixClient;
  let devices: WinixDevice[];

  describe('authentication', () => {
    it('should login and register with cognito', async () => {
      account = await WinixAccount.fromCredentials(USERNAME!, PASSWORD!);
      expect(account).toBeDefined();
      client = new WinixClient(account.getIdentityId());
    }, 30_000);

    it('should get device list', async () => {
      devices = await account.getDevices();
      expect(devices.length).toBeGreaterThan(0);

      for (const d of devices) {
        expect(d.deviceId).toBeTruthy();
        expect(d.modelName).toBeTruthy();
      }
    });
  });

  describe.runIf(hasDevice)('device control', () => {
    let originalPower: Power;
    let originalMode: Mode;
    let originalAirflow: Airflow;

    beforeAll(async () => {
      const status = await paced(() => client.getDeviceStatus(DEVICE_ID!));
      originalPower = status.power;
      originalMode = status.mode;
      originalAirflow = status.airflow;
    });

    it('should get device status', async () => {
      const status = await paced(() => client.getDeviceStatus(DEVICE_ID!));
      expect(Object.values(Power)).toContain(status.power);
      expect(Object.values(Mode)).toContain(status.mode);
      expect(Object.values(Airflow)).toContain(status.airflow);
    }, STEP_TIMEOUT_MS);

    it('should turn device off', async () => {
      await paced(() => client.setPower(DEVICE_ID!, Power.Off));

      const status = await waitForStatus(client, DEVICE_ID!, s => s.power === Power.Off);
      expect(status.power).toBe(Power.Off);
    }, STEP_TIMEOUT_MS);

    it('should turn device on', async () => {
      await paced(() => client.setPower(DEVICE_ID!, Power.On));

      const status = await waitForStatus(client, DEVICE_ID!, s => s.power === Power.On);
      expect(status.power).toBe(Power.On);
    }, STEP_TIMEOUT_MS);

    it('should set mode to manual and airflow to high', async () => {
      // Writes must be serialized, not batched. Switching Auto -> Manual makes the
      // device settle airflow to its manual default, which clobbers any airflow
      // command that arrives inside that transition window. The write is dropped
      // outright, so polling longer never recovers it. Wait for mode to land first.
      await paced(() => client.setMode(DEVICE_ID!, Mode.Manual));
      const modeStatus = await waitForStatus(client, DEVICE_ID!, s => s.mode === Mode.Manual);
      expect(modeStatus.mode).toBe(Mode.Manual);

      await paced(() => client.setAirflow(DEVICE_ID!, Airflow.High));
      const status = await waitForStatus(client, DEVICE_ID!, s => s.airflow === Airflow.High);
      expect(status.mode).toBe(Mode.Manual);
      expect(status.airflow).toBe(Airflow.High);
    }, 2 * STEP_TIMEOUT_MS);

    it('should restore original state', async () => {
      // Serialized for the same reason as the test above: a mode transition
      // clobbers an airflow command sent in the same window.
      await paced(() => client.setMode(DEVICE_ID!, originalMode));
      await waitForStatus(client, DEVICE_ID!, s => s.mode === originalMode);

      // In Auto mode the device drives airflow itself, and an explicit setAirflow
      // does not merely fail to stick: it kicks the device back out of Auto into
      // Manual. So when restoring to Auto, skip the airflow write entirely rather
      // than writing it and ignoring the result.
      const airflowShouldStick = originalMode === Mode.Manual;
      if (airflowShouldStick) {
        await paced(() => client.setAirflow(DEVICE_ID!, originalAirflow));
        await waitForStatus(client, DEVICE_ID!, s => s.airflow === originalAirflow);
      }

      await paced(() => client.setPower(DEVICE_ID!, originalPower));
      const status = await waitForStatus(client, DEVICE_ID!, s => s.power === originalPower);

      expect(status.power).toBe(originalPower);
      expect(status.mode).toBe(originalMode);
      if (airflowShouldStick) {
        expect(status.airflow).toBe(originalAirflow);
      }
    }, 3 * STEP_TIMEOUT_MS);
  });
});
