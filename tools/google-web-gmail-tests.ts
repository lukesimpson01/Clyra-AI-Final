import assert from "node:assert/strict";
import test from "node:test";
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


test("paginates Gmail search beyond the first page and reports exact coverage", async () => {
  const paginatedRequests: URL[] = [];
  const paginatedFetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    paginatedRequests.push(url);
    if (url.pathname.endsWith("/messages")) {
      const token = url.searchParams.get("pageToken");
      const listed = token
        ? { messages:[{ id:"page-two-message" }], resultSizeEstimate:2 }
        : { messages:[{ id:"page-one-message" }], nextPageToken:"page-two", resultSizeEstimate:2 };
      return new Response(JSON.stringify(listed), { status:200 });
    }
    const id = url.pathname.split("/").pop() || "unknown";
    return new Response(JSON.stringify({
      id,
      threadId:"thread-" + id,
      snippet:"Evidence excerpt for " + id,
      payload:{
        mimeType:"text/plain",
        headers:[
          { name:"From", value:"Jordan Smith <jordan@example.com>" },
          { name:"Subject", value:"Financial update" },
          { name:"Date", value:"Mon, 1 Dec 2026 09:00:00 +1100" },
        ],
        body:{ data:encoded("Confirmed invoice amount and due date for " + id) },
      },
    }), { status:200 });
  };
  const result = await searchGoogleGmailMessages({
    query:'from:("Jordan Smith")',
    limit:50,
    accessToken:"test-token",
    fetchImpl:paginatedFetch as unknown as typeof fetch,
  });
  const pageRequests = paginatedRequests.filter((url) => url.pathname.endsWith("/messages"));
  assert.equal(pageRequests.length, 2);
  assert.equal(pageRequests[0].searchParams.get("maxResults"), "20");
  assert.equal(pageRequests[1].searchParams.get("pageToken"), "page-two");
  assert.equal(result.messages.length, 2);
  assert.equal(result.total, 2);
  assert.equal(result.truncated, false);
  assert.match(result.markdown, /Coverage: reviewed 2 unique matching messages/);
});

test("marks a Gmail result set as truncated when the requested cap is reached", async () => {
  const requests: URL[] = [];
  const cappedFetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.pathname.endsWith("/messages")) {
      return new Response(JSON.stringify({
        messages:[{ id:"first-message" }],
        nextPageToken:"still-more",
        resultSizeEstimate:250,
      }), { status:200 });
    }
    return new Response(JSON.stringify({
      id:"first-message",
      snippet:"A message snippet",
      payload:{
        mimeType:"text/plain",
        headers:[{ name:"Subject", value:"Financial update" }],
        body:{ data:encoded("A verified amount and date.") },
      },
    }), { status:200 });
  };
  const result = await searchGoogleGmailMessages({
    query:"from:jordan@example.com",
    limit:1,
    accessToken:"test-token",
    fetchImpl:cappedFetch as unknown as typeof fetch,
  });
  assert.equal(result.messages.length, 1);
  assert.equal(result.total, 250);
  assert.equal(result.truncated, true);
  assert.match(result.markdown, /more messages may remain/i);
  const listRequest = requests.find((url) => url.pathname.endsWith("/messages"));
  assert.equal(listRequest?.searchParams.get("maxResults"), "1");
});
