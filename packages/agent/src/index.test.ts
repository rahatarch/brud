import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AGENT_PACKAGE_NAME } from './index.js';

test('the package entry exposes its name', () => {
  assert.equal(AGENT_PACKAGE_NAME, '@brud/agent');
});
