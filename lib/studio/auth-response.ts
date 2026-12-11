import { boundedBytes, response, StudioError } from "./access";

/** Parse only user-supplied JSON here; unrelated server SyntaxErrors stay 500s. */
export function authenticationJSON(bytes: Buffer): Record<string, unknown> {
  let input: unknown;
  try { input = JSON.parse(bytes.toString("utf8")); }
  catch (error) {
    if (error instanceof SyntaxError) throw new StudioError("This request could not be read. Reload the page and try again.", 400);
    throw error;
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new StudioError("This request could not be read. Reload the page and try again.", 400);
  return input as Record<string, unknown>;
}

/** Keep Better Auth's responses intact, including its status, cookies and codes. */
export async function authenticationPost(request: Request, handle: (bytes: Awaited<ReturnType<typeof boundedBytes>>) => Promise<Response>): Promise<Response> {
  try { return await handle(await boundedBytes(request, 32 * 1024)); }
  catch (error) {
    if (error instanceof StudioError) {
      const message = error.status === 413 ? "This request is too large. Reload the page and try again." : error.message;
      return response({ code: error.status === 413 ? "REQUEST_TOO_LARGE" : error.status >= 500 ? "AUTHENTICATION_UNAVAILABLE" : "INVALID_AUTHENTICATION_REQUEST", message, error: message }, error.status);
    }
    // Authentication exceptions can contain passwords, reset tokens or query
    // details. Record the failure without logging the exception or request.
    console.error("Authentication request failed unexpectedly.");
    const message = "Account services are temporarily unavailable. Please try again shortly.";
    return response({ code: "AUTHENTICATION_UNAVAILABLE", message, error: message }, 500);
  }
}
