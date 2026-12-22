import process from "node:process";

const apiKey = (process.env.FIREBASE_STAGING_WEB_API_KEY || "").trim();
const workerUrl = "https://anas-erp-openai-ai-staging.amin545677.workers.dev";
const stagingOrigin = "https://anas-erp-staging-a25e1.web.app";
let idToken = null;
let requestId = null;
let failure = null;
let cleanupFailure = null;

try {
  if (!apiKey) throw new Error("FIREBASE_STAGING_WEB_API_KEY is not configured.");
  const healthResponse = await fetch(workerUrl + "/health", {
    headers: { Origin: stagingOrigin },
    signal: AbortSignal.timeout(15000)
  });
  const health = await healthResponse.json().catch(() => ({}));
  if (!healthResponse.ok || health.service !== "anas-erp-openai-ai-staging" ||
      health.configured !== true || health.rateLimitConfigured !== true) {
    throw new Error("Dedicated Staging AI Worker health/configuration check failed.");
  }

  const signInResponse = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + encodeURIComponent(apiKey),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: stagingOrigin,
        Referer: stagingOrigin + "/"
      },
      body: JSON.stringify({ returnSecureToken: true }),
      signal: AbortSignal.timeout(15000)
    }
  );
  const signIn = await signInResponse.json().catch(() => ({}));
  if (!signInResponse.ok || !signIn.idToken) {
    throw new Error("Firebase Staging anonymous sign-in failed (HTTP " + signInResponse.status +
      "): " + String(signIn.error?.message || "No ID token returned").slice(0, 180));
  }
  idToken = signIn.idToken;

  const response = await fetch(workerUrl + "/", {
    method: "POST",
    headers: {
      Origin: stagingOrigin,
      Authorization: "Bearer " + idToken,
      "Content-Type": "application/json",
      Accept: "text/event-stream"
    },
    body: JSON.stringify({
      type: "chat",
      message: "Reply with exactly ANAS_AI_LIVE_OK and nothing else.",
      language: "en",
      stream: true,
      webSearch: false
    }),
    signal: AbortSignal.timeout(50000),
    cache: "no-store"
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error("Staging AI Worker returned HTTP " + response.status + ": " + body.slice(0, 180));
  }
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("text/event-stream")) {
    throw new Error("Staging AI Worker did not return a Server-Sent Events stream.");
  }
  if (response.headers.get("access-control-allow-origin") !== stagingOrigin) {
    throw new Error("Staging AI Worker response did not expose the expected CORS origin.");
  }

  const raw = await response.text();
  let answer = "";
  let done = false;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data) continue;
    if (data === "[DONE]") { done = true; continue; }
    let event;
    try { event = JSON.parse(data); } catch { continue; }
    if (event.requestId) requestId = String(event.requestId);
    if (event.error) throw new Error("OpenAI streaming error: " + String(event.error).slice(0, 180));
    if (typeof event.delta === "string") answer += event.delta;
  }
  if (!done) throw new Error("OpenAI stream ended without the [DONE] marker.");
  if (!requestId) throw new Error("Staging AI Worker stream did not include a trace Request ID.");
  if (!answer.includes("ANAS_AI_LIVE_OK")) {
    throw new Error("OpenAI returned a stream but not the expected verification token.");
  }
} catch (error) {
  failure = error;
} finally {
  if (idToken) {
    try {
      const deletion = await fetch(
        "https://identitytoolkit.googleapis.com/v1/accounts:delete?key=" + encodeURIComponent(apiKey),
        {
          method: "POST",
          headers: {
        "Content-Type": "application/json",
        Origin: stagingOrigin,
        Referer: stagingOrigin + "/"
      },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(15000)
        }
      );
      if (!deletion.ok) throw new Error("Firebase temporary-user deletion returned HTTP " + deletion.status);
    } catch (error) {
      cleanupFailure = error;
    }
  }
}

if (failure) {
  console.error("FAIL: " + failure.message);
  if (cleanupFailure) console.error("CLEANUP WARNING: " + cleanupFailure.message);
  process.exitCode = 1;
} else if (cleanupFailure) {
  console.error("FAIL: OpenAI smoke passed, but temporary Firebase user cleanup failed: " + cleanupFailure.message);
  process.exitCode = 1;
} else {
  console.log("PASS: authenticated Firebase Staging token, isolated AI Worker, real OpenAI streaming response, and temporary-user cleanup verified.");
}
