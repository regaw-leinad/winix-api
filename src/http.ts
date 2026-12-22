import axios, { AxiosRequestConfig, AxiosResponse, RawAxiosRequestHeaders } from 'axios';
import { WINIX_APP } from './winix-app';

export type HttpConfig = Omit<AxiosRequestConfig, 'headers'> & { headers?: RawAxiosRequestHeaders };

// Winix can hang instead of failing.
export const REQUEST_TIMEOUT_MS = 15_000;

export function httpGet<T>(url: string, config: HttpConfig = {}): Promise<AxiosResponse<T>> {
  return axios.get<T>(url, withDefaults(config));
}

export function httpPost<T>(url: string, data: unknown, config: HttpConfig = {}): Promise<AxiosResponse<T>> {
  return axios.post<T>(url, data, withDefaults(config));
}

function withDefaults(config: HttpConfig): AxiosRequestConfig {
  return {
    timeout: REQUEST_TIMEOUT_MS,
    ...config,
    headers: { 'User-Agent': WINIX_APP.userAgent, ...config.headers },
  };
}
