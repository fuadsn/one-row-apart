import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runSession } from '../examples/session.js';

const serverPath = fileURLToPath(new URL('../examples/release-server.js', import.meta.url));

test('release triage session exercises local tools, parallel reads, retry, and actionable failure', async () => {
  const started = performance.now();
  const calls = await runSession(process.execPath, [serverPath]);
  const elapsed = performance.now() - started;

  assert.equal(calls.length, 10);
  assert.deepEqual(calls.map(({ name }) => name), [
    'get_repo',
    'build_check',
    'region_health',
    'check_dependency',
    'check_dependency',
    'get_logs',
    'deploy_status',
    'get_release_notes',
    'verify_access',
    'validate_target',
  ]);
  assert.equal(calls[1].result.structuredContent.status, 'passed');
  assert.equal(calls[2].result.structuredContent.status, 'healthy');
  assert.ok(calls[2].completedOrder < calls[1].completedOrder, 'short region read should reply before build');
  assert.equal(calls[3].result.isError, true);
  assert.equal(calls[3].result.structuredContent.code, 'DEPENDENCY_MIRROR_TIMEOUT');
  assert.match(calls[3].result.content[0].text, /retry this exact check/i);
  assert.deepEqual(calls[3].args, calls[4].args);
  assert.equal(calls[4].result.isError, undefined);
  assert.equal(calls[4].result.structuredContent.status, 'available');
  assert.ok(calls[6].completedOrder < calls[5].completedOrder, 'deploy read should reply before log summary');
  assert.equal(calls[8].args.access_token, 'synthetic_demo_token_not_a_credential');
  assert.equal(calls.at(-1).result.isError, true);
  assert.equal(calls.at(-1).result.structuredContent.code, 'TARGET_VERSION_MISMATCH');
  assert.equal(calls.at(-1).result.structuredContent.action, 'update_target_pin');
  // The completion-order assertions above prove overlap even on busy runners.
  assert.ok(elapsed >= 1_700 && elapsed < 12_000, `unexpected runtime: ${elapsed}ms`);
});

test('stdio fixture writes protocol only to stdout', async () => {
  const child = spawn(process.execPath, [serverPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  child.stdin.end();
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  assert.equal(stderr, '');
  assert.equal(stdout, '');
});
