// Strictly in-memory token store (never stored in localStorage or sessionStorage)
let memorySessionToken: string | null = null;
let firebaseTokenProvider: (() => Promise<string | null>) | null = null;

export function setSessionToken(token: string | null) {
  memorySessionToken = token;
}

export function setFirebaseTokenProvider(fn: (() => Promise<string | null>) | null) {
  firebaseTokenProvider = fn;
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  if (firebaseTokenProvider) {
    try {
      return await firebaseTokenProvider();
    } catch {
      return null;
    }
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  data?: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (!headers.has('Content-Type') && rest.body && typeof rest.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  if (!skipAuth) {
    const token = await getActiveBearerToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const res = await fetch(url, { ...rest, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let message = `Permintaan gagal (${res.status})`;
    let data: unknown = undefined;
    if (contentType.includes('application/json')) {
      try {
        data = await res.json();
        if (data && typeof data === 'object' && 'error' in data) {
          message = String((data as { error: string }).error);
        }
      } catch {
        // ignore parse failure
      }
    }
    throw new ApiError(message, res.status, data);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function apiDownloadFile(url: string, fallbackFilename: string): Promise<void> {
  const token = await getActiveBearerToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(url, { headers });
  if (!res.ok) {
    let msg = 'Gagal mengunduh berkas.';
    try {
      const json = await res.json();
      if (json?.error) msg = json.error;
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status);
  }

  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function apiFetchBlobUrl(url: string): Promise<string> {
  const token = await getActiveBearerToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error('Gagal memuat media');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
    reader.readAsDataURL(file);
  });
}
