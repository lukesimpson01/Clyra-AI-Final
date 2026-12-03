import assert from "node:assert/strict";
import { searchGoogleGmailMessages } from "../lib/google/web-oauth";

const encode = (value: string) => Buffer.from(value, "utf8").toString("base64url");
const requests: Array<{ url: URL; authorization: string }> = [];

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  requests.push({ url, authorization: new Headers(init?.headers).get("authorization") || "" });
  if (url.pathname.endsWith("/messages")) {
    return new Response(JSON.stringify({
      messages: [{ id: "msg-1", threadId: "thread-1" }, { id: "msg-2", threadId: "thread-2" }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (url.pathname.endsWith("/messages/msg-1")) {
    return new Response(JSON.stringify({
      id: "msg-1",
      threadId: "thread-1",
      snippet: "Invoice summary",
      payload: {
        mimeType: "multipart/alternative",
        headers: [
          { name: "From", value: "Sarah Smith <sarah@example.com>" },
          { name: "To", value: "accounts@example.com" },
          { name: "Subject", value: "Invoice and revenue forecast" },
          { name: "Date", value: "Wed, 2 Dec 2026 09:30:00 +1100" },
        ],
        parts: [
          { mimeType: "text/plain", body: { data: encode("Invoice total: AUD 4,250. Payment due 15 December.") } },
          { mimeType: "text/html", body: { data: encode("<p>Do not use the HTML alternative.</p>") } },
        ],
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (url.pathname.endsWith("/messages/msg-2")) {
    return new Response(JSON.stringify({
      id: "msg-2",
      threadId: "thread-2",
      payload: {
        mimeType: "text/html",
        headers: [
          { name: "From", value: "Sarah Smith <sarah@example.com>" },
          { name: "Subject", value: "Updated payment status" },
          { name: "Date", value: "Thu, 3 Dec 2026 10:00:00 +1100" },
        ],
        body: { data: encode("<html><body><p>Payment received.</p><script>secretTrackingCode()</script><p>Balance is zero.</p></body></html>") },
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response(JSON.stringify({ error: { message: "Unexpected test URL" } }), { status: 404 });
}) as typeof fetch;

async function main() {
  const result = await searchGoogleGmailMessages({
    query: "from:(Sarah Smith)",
    limit: 99,
    accessToken: "test-google-token",
    fetchImpl: fakeFetch,
  });

  assert.equal(result.messages.length, 2, "Gmail results should be deduplicated and bounded");
  assert.equal(result.messages[0].from, "Sarah Smith <sarah@example.com>");
  assert.equal(result.messages[0].subject, "Invoice and revenue forecast");
  assert.match(result.messages[0].body, /AUD 4,250/);
  assert.doesNotMatch(result.messages[0].body, /HTML alternative/);
  assert.equal(result.messages[1].subject, "Updated payment status");
  assert.match(result.messages[1].body, /Payment received/);
  assert.match(result.messages[1].body, /Balance is zero/);
  assert.doesNotMatch(result.messages[1].body, /secretTrackingCode|<script/i);
  assert.match(result.markdown, /Gmail message ID: msg-1/);
  assert.match(result.markdown, /Wed, 2 Dec 2026/);

  const listRequest = requests.find((request) => request.url.pathname.endsWith("/messages"))!;
  assert.equal(listRequest.url.searchParams.get("q"), "from:(Sarah Smith)");
  assert.equal(listRequest.url.searchParams.get("maxResults"), "20", "the Gmail search must enforce its provider-safe cap");
  assert.ok(requests.every((request) => request.authorization === "Bearer test-google-token"));

  await assert.rejects(
    () => searchGoogleGmailMessages({ query: "", accessToken: "test", fetchImpl: fakeFetch }),
    /Gmail search query is required/,
  );

  const failedFetch = (async () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })) as typeof fetch;
  await assert.rejects(
    () => searchGoogleGmailMessages({ query: "from:sarah@example.com", accessToken: "test", fetchImpl: failedFetch }),
    /Gmail search failed \(HTTP 403\)/,
  );

  process.stdout.write("Google web Gmail tests passed.\n");
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
