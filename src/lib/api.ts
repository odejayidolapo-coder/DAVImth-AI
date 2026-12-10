const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

type RequestOptions = { responseType?: 'json' | 'blob' };

async function request(method: string, path: string, body?: unknown, options: RequestOptions = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.responseType === 'blob' ? { Accept: 'audio/mpeg, application/octet-stream' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  let data: unknown;
  if (options.responseType === 'blob' && response.ok) {
    data = await response.blob();
  } else {
    const raw = await response.text().catch(() => '');
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = { error: raw.trim().slice(0, 240) || `Server returned HTTP ${response.status} without a JSON response.` };
    }
  }

  if (!response.ok) {
    let errorData = data as { error?: string };
    if (data instanceof Blob) {
      const raw = await data.text().catch(() => '');
      try { errorData = JSON.parse(raw) as { error?: string }; } catch { errorData = {}; }
    }
    const error = new Error(errorData?.error || `Request failed (HTTP ${response.status})`) as Error & {
      response?: { status: number; data: unknown };
    };
    error.response = { status: response.status, data: errorData };
    throw error;
  }

  return { data, status: response.status };
}

export const api = {
  get: (path: string) => request('GET', path),
  post: (path: string, body?: unknown, options?: RequestOptions) => request('POST', path, body, options),
  put: (path: string, body?: unknown) => request('PUT', path, body),
  patch: (path: string, body?: unknown) => request('PATCH', path, body),
  delete: (path: string) => request('DELETE', path),
};
