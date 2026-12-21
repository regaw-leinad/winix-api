export interface WinixDevice {
  deviceId: string;
  modelId: string;
  modelIdAwsIot: string;
  modelName: string;
  productGroup: string;
  modelGroupId: string;
  mac: string;
  deviceAlias: string;
  deviceLocCode: string;
  wifiVer: string;
  mcuVer: string;
  updateWifiVer: string;
  updateMcuVer: string;
  popupType: string;
  timezone: number;
  filterReplaceDate: string;
  masterYn: string;
  drsYn: string;
  filterMaxPeriod: string;
  // Months. The Winix app uses the lower of the two.
  userFilterMaxPeriod: string | null;
  modelFilterMaxPeriod: string | null;
  fullWaterBucketAlarm: string;
  filterAlarmMonth: string | null;
  filterUsage: number;
  regWorkTime: string | null;
  regCountry: string | null;
}
