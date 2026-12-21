import { createHash, createHmac } from 'crypto';
import { WinixAwsCredentials } from '../account/winix-aws-credentials';

// Pulled from Winix Smart v1.6.8 (Android) APK.
export const IOT_HOST = 'aw8th5c7y0s10-ats.iot.us-east-1.amazonaws.com';
const IOT_REGION = 'us-east-1';
const IOT_SERVICE = 'iotdevicegateway';
const ALGORITHM = 'AWS4-HMAC-SHA256';

const hmac = (key: string | Buffer, data: string): Buffer => createHmac('sha256', key).update(data).digest();
const sha256 = (data: string): string => createHash('sha256').update(data).digest('hex');

export function signIotWebsocketUrl(credentials: WinixAwsCredentials, now: Date = new Date()): string {
  const timestamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = timestamp.slice(0, 8);
  const scope = `${date}/${IOT_REGION}/${IOT_SERVICE}/aws4_request`;

  const query = [
    `X-Amz-Algorithm=${ALGORITHM}`,
    `X-Amz-Credential=${encodeURIComponent(`${credentials.accessKeyId}/${scope}`)}`,
    `X-Amz-Date=${timestamp}`,
    'X-Amz-SignedHeaders=host',
  ].join('&');

  const canonicalRequest = ['GET', '/mqtt', query, `host:${IOT_HOST}`, '', 'host', sha256('')].join('\n');
  const stringToSign = [ALGORITHM, timestamp, scope, sha256(canonicalRequest)].join('\n');

  const dateKey = hmac(`AWS4${credentials.secretAccessKey}`, date);
  const signingKey = hmac(hmac(hmac(dateKey, IOT_REGION), IOT_SERVICE), 'aws4_request');
  const signature = hmac(signingKey, stringToSign).toString('hex');

  // AWS IoT wants the session token left out of the signature and added after it.
  const token = encodeURIComponent(credentials.sessionToken);
  return `wss://${IOT_HOST}/mqtt?${query}&X-Amz-Signature=${signature}&X-Amz-Security-Token=${token}`;
}
