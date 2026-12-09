export function createClock(initial = new Date()) {
  let current = new Date(initial);
  return {
    now: () => new Date(current),
    at: (isoOrDate) => {
      current = new Date(isoOrDate);
      return new Date(current);
    },
    advanceMs: (ms) => {
      current = new Date(current.getTime() + ms);
      return new Date(current);
    },
    advanceDays: (days) => {
      current = new Date(current.getTime() + days * 24 * 60 * 60 * 1000);
      return new Date(current);
    },
  };
}

export const at = (isoOrDate) => new Date(isoOrDate);
