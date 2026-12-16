import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { MachinePolicyStore } from '../src/server/machine-policy.js';

it('does not apply a machine policy update when persistence fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-machine-policy-'));
  const store = new MachinePolicyStore(dir);
  const before = store.get();

  fs.rmSync(dir, { recursive: true, force: true });
  expect(() => store.update({ allowSetMode: true, allowedModes: ['bypass'] })).toThrow();
  expect(store.get()).toEqual(before);
});
