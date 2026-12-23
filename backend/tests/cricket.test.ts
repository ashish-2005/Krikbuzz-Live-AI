import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateRunRate,
  formatOvers,
  getRunsBucket,
  scorePrediction,
} from "../src/utils/cricket.js";

test("formatOvers handles legal balls accurately", () => {
  assert.equal(formatOvers(0), "0.0");
  assert.equal(formatOvers(1), "0.1");
  assert.equal(formatOvers(5), "0.5");
  assert.equal(formatOvers(6), "1.0");
  assert.equal(formatOvers(14), "2.2");
  assert.equal(formatOvers(120), "20.0");
});

test("calculateRunRate rounds to 2 decimals and guards zero balls", () => {
  assert.equal(calculateRunRate(0, 0), 0);
  assert.equal(calculateRunRate(10, 0), 0);
  assert.equal(calculateRunRate(6, 6), 6);
  assert.equal(calculateRunRate(10, 6), 10);
  assert.equal(calculateRunRate(10, 7), 8.57);
  assert.equal(calculateRunRate(180, 120), 9);
});

test("getRunsBucket maps over totals correctly", () => {
  assert.equal(getRunsBucket(0), "0-5");
  assert.equal(getRunsBucket(5), "0-5");
  assert.equal(getRunsBucket(6), "6-10");
  assert.equal(getRunsBucket(10), "6-10");
  assert.equal(getRunsBucket(11), "11+");
  assert.equal(getRunsBucket(24), "11+");
});

test("scorePrediction awards 10 exact, 3 adjacent, 0 otherwise", () => {
  assert.equal(scorePrediction("0-5", "0-5"), 10);
  assert.equal(scorePrediction("6-10", "6-10"), 10);
  assert.equal(scorePrediction("11+", "11+"), 10);

  assert.equal(scorePrediction("0-5", "6-10"), 3);
  assert.equal(scorePrediction("6-10", "0-5"), 3);
  assert.equal(scorePrediction("6-10", "11+"), 3);
  assert.equal(scorePrediction("11+", "6-10"), 3);

  assert.equal(scorePrediction("0-5", "11+"), 0);
  assert.equal(scorePrediction("11+", "0-5"), 0);
});
