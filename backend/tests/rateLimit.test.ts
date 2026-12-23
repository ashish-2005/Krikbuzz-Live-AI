import assert from "node:assert/strict";
import test from "node:test";
import {
  checkChatRateLimit,
  resetRateLimiter,
} from "../src/services/rateLimit.service.js";

test("checkChatRateLimit allows 5 messages in 10 seconds and blocks the 6th", () => {
  resetRateLimiter();

  for (let i = 1; i <= 5; i++) {
    const result = checkChatRateLimit("user-1", "demo");
    assert.equal(result.allowed, true, `message ${i} should be allowed`);
    assert.equal(result.remaining, 5 - i);
  }

  const blocked = checkChatRateLimit("user-1", "demo");
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1 && blocked.retryAfterSeconds <= 10);

  // Different user is independent
  const otherUser = checkChatRateLimit("user-2", "demo");
  assert.equal(otherUser.allowed, true);
});
