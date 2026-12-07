// Audit store for compliance (DP-4). In the demo it is an append-only list held in memory. In a
// real system it would wrap the access-controlled audit service. Nothing writes to it yet: the export
// feature (spec/order-export.md, R-3) is the first code that will.
const ENTRIES = [];

export function write(entry) {
  ENTRIES.push({ ...entry, at: new Date().toISOString() });
}

export function readAll() {
  return [...ENTRIES];
}

export function reset() {
  ENTRIES.length = 0;
}
