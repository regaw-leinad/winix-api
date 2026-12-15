import axios, { AxiosRequestConfig, AxiosResponse, RawAxiosRequestHeaders } from 'axios';
import { WINIX_APP } from './winix-app';

export type HttpConfig = Omit<AxiosRequestConfig, 'headers'> & { headers?: RawAxiosRequestHeaders };

export function httpGet<T>(url: string, config: HttpConfig = {}): Promise<AxiosResponse<T>> {
  return axios.get<T>(url, withAppHeaders(config));
}

export function httpPost<T>(url: string, data: unknown, config: HttpConfig = {}): Promise<AxiosResponse<T>> {
  return axios.post<T>(url, data, withAppHeaders(config));
}

function withAppHeaders(config: HttpConfig): AxiosRequestConfig {
  return { ...config, headers: { 'User-Agent': WINIX_APP.userAgent, ...config.headers } };
}
