// Session tokens are held strictly in memory (never localStorage or sessionStorage).
let authToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  spoofDetected?: boolean;
  constructor(message: string, status: number, spoofDetected?: boolean) {
    super(message);
    this.status = status;
    this.spoofDetected = spoofDetected;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  if (response.status === 401 && onUnauthorizedHandler && authToken) {
    onUnauthorizedHandler();
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    const text = await response.text();
    data = text ? { error: text } : null;
  }

  if (!response.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as {
      error?: string;
      spoofDetected?: boolean;
    };
    throw new ApiError(
      errObj.error || `Request failed with status ${response.status}`,
      response.status,
      errObj.spoofDetected,
    );
  }

  return data as T;
}

export async function fetchAuthenticatedBlob(path: string): Promise<Blob> {
  const headers = new Headers();
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  const response = await fetch(path, { headers });
  if (response.status === 401 && onUnauthorizedHandler && authToken) {
    onUnauthorizedHandler();
  }
  if (!response.ok) {
    let msg = `Download failed (${response.status})`;
    try {
      const json = await response.json();
      if (json?.error) msg = json.error;
    } catch {
      // ignore parse failure
    }
    throw new ApiError(msg, response.status);
  }
  return response.blob();
}

export async function downloadAuthenticatedFile(
  path: string,
  filename: string,
): Promise<void> {
  const blob = await fetchAuthenticatedBlob(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
