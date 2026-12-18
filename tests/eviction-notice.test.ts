import assert from "node:assert/strict";
import { test } from "node:test";
import { threadEvictionNotice } from "../src/ui/eviction-notice.ts";

test("eviction notice names the policy action, limit and evicted paths", () => {
  assert.equal(
    threadEvictionNotice({ policy: "rotate", retained: 8, maxThreads: 8, paths: ["/root/a"] }),
    "Thread limit reached (8/8): rotating out oldest agent /root/a",
  );
  assert.equal(
    threadEvictionNotice({ policy: "reap", retained: 8, maxThreads: 8, paths: ["/root/a"] }),
    "Thread limit reached (8/8): reaping oldest completed agent /root/a",
  );
  assert.equal(
    threadEvictionNotice({
      policy: "reap",
      retained: 9,
      maxThreads: 8,
      paths: ["/root/a", "/root/b"],
    }),
    "Thread limit reached (9/8): reaping 2 oldest completed agents: /root/a, /root/b",
  );
  assert.equal(
    threadEvictionNotice({
      policy: "rotate",
      retained: 4,
      maxThreads: 3,
      paths: ["/root/a", "/root/b"],
    }),
    "Thread limit reached (4/3): rotating out 2 oldest agents: /root/a, /root/b",
  );
});
