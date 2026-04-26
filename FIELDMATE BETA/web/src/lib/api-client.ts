// ============================================================
// FIELDMATE BETA 1 — Axios API Client
// Centralized HTTP client with JWT injection + error handling
// ============================================================

import axios, { AxiosError, AxiosRequestConfig } from 'axios';
import { getToken, clearSession } from './auth';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4100/api/v1';

const apiClient = axios.create({
  baseURL: API_BASE,
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
});

// ─── Request Interceptor: inject JWT ─────────────────────────
apiClient.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ─── Response Interceptor: handle 401 globally ───────────────
apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      clearSession();
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// ============================================================
// TYPED FETCH HELPERS
// ============================================================

export async function apiFetch<T>(
  endpoint: string,
  config?: AxiosRequestConfig
): Promise<T> {
  const response = await apiClient.get<{ success: boolean; data: T }>(
    endpoint,
    config
  );
  return response.data.data;
}

export async function apiPost<T>(
  endpoint: string,
  body: unknown,
  config?: AxiosRequestConfig
): Promise<T> {
  const response = await apiClient.post<{ success: boolean; data?: T; token?: string; user?: T }>(
    endpoint,
    body,
    config
  );
  return response.data as T;
}

export default apiClient;
