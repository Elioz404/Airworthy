// System clock: the only place the app reads the wall clock.
export const systemClock = Object.freeze({ now: () => new Date().toISOString() });
