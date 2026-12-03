import test from "node:test";
import assert from "node:assert/strict";
import {
  findMatchingNotesFolder,
  gmailQueryForPrompt,
  isEmailBackedNotesRequest,
} from "../electron/google-workspace-intent.mjs";

test("email-to-Notes intent is recognised as a cross-app task", () => {
  assert.equal(
    isEmailBackedNotesRequest("Look through my emails from Jordan Smith and make me notes for my financial report"),
    true,
  );
  assert.equal(isEmailBackedNotesRequest("Create a project note from my meeting transcript"), false);
});

test("Gmail query extracts the sender instead of the rest of the instruction", () => {
  assert.equal(
    gmailQueryForPrompt("Look through my emails from Jordan Smith and make me notes for my financial report"),
    'from:("Jordan Smith")',
  );
  assert.equal(
    gmailQueryForPrompt("Find unread emails from jane@example.com in the last 90 days"),
    "is:unread newer_than:90d from:jane@example.com",
  );
});

test("unbounded 'all emails' requests are scoped away from spam and trash", () => {
  assert.equal(
    gmailQueryForPrompt("Create notes from all my emails"),
    "in:anywhere -in:spam -in:trash",
  );
});

test("matching Notes folders prefer the strongest unique theme", () => {
  const pages = [
    { id: "finance", kind: "folder", title: "Finance" },
    { id: "reports", kind: "folder", title: "Reports" },
    { id: "financial-reports", kind: "folder", title: "Financial Reports" },
    { id: "client-page", kind: "page", title: "Client Finance" },
  ];
  assert.deepEqual(
    findMatchingNotesFolder(pages, "Make notes from emails for my financial report"),
    { id: "financial-reports", title: "Financial Reports" },
  );
});

test("folder matching ignores locked, trashed, and ambiguous folders", () => {
  assert.equal(findMatchingNotesFolder([
    { id: "locked", kind: "folder", title: "Finance", locked: true },
    { id: "trashed", kind: "folder", title: "Financial Reports", trashed_at: "2026-01-01" },
  ], "financial report"), null);
  assert.equal(findMatchingNotesFolder([
    { id: "finance", kind: "folder", title: "Finance" },
    { id: "accounting", kind: "folder", title: "Accounting" },
  ], "financial report"), null);
});
