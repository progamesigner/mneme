// The local rate limiter resets its counters on each wall-clock minute, so a test that counts
// uploads waits for a new minute unless most of the current one is left.
export const RATE_TEST_TIMEOUT = 120_000;
export const freshRateWindow = async () => {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 45_000) await new Promise((done) => setTimeout(done, left + 100));
};
