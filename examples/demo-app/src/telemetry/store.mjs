// Request telemetry for the admin console: one JSON line per request, appended to
// metrics/requests.jsonl. The Maintain exercise reads this file, so the p95 value that leaves the
// control band comes from requests that have just been made and not from a prepared CSV.
import fs from 'node:fs';
import path from 'node:path';

export function makeStore(dir) {
  if (!dir) return { record() {}, recent: () => [], file: null };
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'requests.jsonl');
  return {
    file,
    record(entry) {
      // The series is reset by running `rm -r metrics` while the app is running, so
      // create the folder again if it has been removed.
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(file, JSON.stringify(entry) + '\n');
    },
    recent(n = 200) {
      if (!fs.existsSync(file)) return [];
      const lines = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
      return lines.slice(-n).map((l) => JSON.parse(l));
    },
  };
}

export function p95(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
}
