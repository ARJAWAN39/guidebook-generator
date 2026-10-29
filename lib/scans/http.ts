export class HttpBodyError extends Error {
  constructor(readonly status: 400 | 413 | 415, message: string) {
    super(message);
    this.name = "HttpBodyError";
  }
}

export async function readJsonBody<T>(request: Request, maxBytes = 64 * 1024): Promise<T> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new HttpBodyError(415, "Content-Type must be application/json");
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpBodyError(413, "Request body is too large");
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    throw new HttpBodyError(413, "Request body is too large");
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpBodyError(400, "Request body must be valid JSON");
  }
}
