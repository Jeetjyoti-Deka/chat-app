export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

// The backend answers errors with plain text (http.Error). JSON {error} is
// still accepted in case that changes.
async function errorMessage(res: Response): Promise<string> {
  const fallback = "Something went wrong. Please try again later.";
  try {
    if (res.headers.get("content-type")?.includes("application/json")) {
      const data = await res.json();
      return data.error || fallback;
    }
    return (await res.text()).trim() || fallback;
  } catch {
    return fallback;
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: HeadersInit = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    (headers as Record<string, string>)["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    credentials: "include", // send the session cookie cross-origin (needs CORS on the backend)
  });

  if (res.status === 401) {
    window.dispatchEvent(new Event("unauthorized"));
    throw new ApiError(401, "unauthorized");
  }

  if (!res.ok) {
    throw new ApiError(res.status, await errorMessage(res));
  }

  if (res.headers.get("content-type")?.includes("application/json")) {
    return res.json();
  }

  return undefined as T; // 204 No Content
}

export const apiClient = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
