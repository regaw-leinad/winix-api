export interface WinixModelGroup {
  modelGroupId: string;
  modelId: string;
  modelGroupName: string;
  region: string;
  modelInfoList: WinixModel[];
}

export interface WinixModel {
  modelGroupId: string;
  modelId: string;
  modelName: string;
  productGroup: string;
  productGroupName: string;
  controlInfoList: WinixModelAttribute[];
  sensorInfoList: WinixModelAttribute[];
}

export interface WinixModelAttribute {
  attrId: string;
  attrNm: string;
  attrEnm: string;
  // Value labels as "value:label/value:label". attrVal can be Korean; attrEval is English.
  attrVal: string;
  attrEval: string | null;
  min: string | null;
  max: string | null;
  interval: string | null;
}
