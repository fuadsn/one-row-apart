import test from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../src/redact.js';

test('masks explicit header lines and drops sensitive schema literals', () => {
  const example = {
    text: 'Headers:\nAuthorization: Bearer demo\nX-API-Key: sample\nSet-Cookie: sid=test; Secure',
    inputSchema: { properties: { api_key: { type: 'string', default: 'example', examples: ['example'] } } },
  }
  const { value, count } = redact(example)
  assert.equal(value.text, 'Headers:\nAuthorization: Bearer [REDACTED]\nX-API-Key: [REDACTED]\nSet-Cookie: [REDACTED]')
  assert.deepEqual(value.inputSchema.properties.api_key, { type: 'string' })
  assert.equal(count, 5)
  assert.deepEqual(redact(value), { value, count: 0 })
})

test('redacts exact sensitive keys across camel, snake, kebab and case variants', () => {
  const input = {
    password: 'p1',
    passwd: 'p2',
    passphrase: 'p3',
    apiKey: 'k1',
    api_key: 'k2',
    'X-API-Key': 'k3',
    Authorization: 'Bearer topsecretvalue',
    auth: 'raw-auth-value',
    cookie: 'session=abc',
    'set-cookie': 'sid=abc; HttpOnly',
    accessToken: 'at',
    refresh_token: 'rt',
    clientSecret: 'cs',
    credentials: { user: 'u', pass: 'p' },
    token: 'tok',
    sessionId: 'sid',
    accessKeyId: 'AKIAEXAMPLE',
  };
  const snapshot = structuredClone(input);
  const { value, count } = redact(input);

  assert.deepEqual(input, snapshot, 'input must not be mutated');
  assert.notEqual(value, input);
  for (const key of Object.keys(input)) {
    assert.equal(value[key], '[REDACTED]', key);
  }
  assert.equal(count, Object.keys(input).length);
  assert.ok(!JSON.stringify(value).includes('topsecretvalue'));
});

test('does not redact lookalike or ordinary keys', () => {
  const input = {
    tokenCount: 42,
    tokens: [1, 2],
    author: 'Ada',
    key: 'sort-order',
    monkey: 'banana',
    passwordHint: 'pet name',
    apiKeyId: 'public-id',
    'x-request-id': 'req-123',
  };
  const { value, count } = redact(input);
  assert.deepEqual(value, input);
  assert.equal(count, 0);
});

test('handles nested arrays and objects and returns fresh containers', () => {
  const input = {
    calls: [
      { id: '1', args: { nested: [{ api_key: 'secret1' }, { safe: 'hello' }] } },
      { id: '2', args: { list: ['Bearer abc123', 'plain', { refreshToken: 'r' }] } },
    ],
  };
  const { value } = redact(input);
  assert.equal(value.calls[0].args.nested[0].api_key, '[REDACTED]');
  assert.equal(value.calls[0].args.nested[1].safe, 'hello');
  assert.equal(value.calls[1].args.list[0], 'Bearer [REDACTED]');
  assert.equal(value.calls[1].args.list[1], 'plain');
  assert.equal(value.calls[1].args.list[2].refreshToken, '[REDACTED]');
  assert.notEqual(value.calls, input.calls);
  assert.notEqual(value.calls[0].args.nested[0], input.calls[0].args.nested[0]);
  assert.equal(input.calls[1].args.list[2].refreshToken, 'r');
});

test('redacts Bearer and Basic auth tokens in free text without harming prose', () => {
  const input = {
    a: 'Authorization: Bearer abc123.def-456',
    b: 'use Basic dXNlcjpwYXNz when calling',
    c: 'Basic authentication is described here',
    d: 'Bearer tokens are supported',
    e: 'Headers: bearer tok_1 and basic YWJjZA==',
  };
  const { value } = redact(input);
  assert.equal(value.a, 'Authorization: Bearer [REDACTED]');
  assert.equal(value.b, 'use Basic [REDACTED] when calling');
  assert.equal(value.c, input.c);
  assert.equal(value.d, input.d);
  assert.equal(value.e, 'Headers: bearer [REDACTED] and basic [REDACTED]');
});

test('redacts common API token formats including xai- keys', () => {
  const secrets = [
    'xai-abc123DEF456ghi789',
    'sk-proj-abc123DEF456',
    'sk-ant-api03-abc123DEF456',
    'sk_live_abc123DEF456',
    'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'github_pat_11ABCDEFG_abcdefghijklmnopqrstuvwxyz',
    'glpat-abcdefghij123456',
    'xoxb-123456789-abcdefghij',
    'AIzaSyA1234567890abcdefghijklmnopqrstuv',
    'AKIAIOSFODNN7EXAMPLE',
    'npm_abcdefghijklmnopqrstuvwxyz0123456789',
    'hf_abcdefghijklmnopqrstuvwxyz',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  ];
  for (const secret of secrets) {
    const { value, count } = redact({ text: `token is ${secret} ok`, secret });
    assert.ok(!JSON.stringify(value).includes(secret), `leaked ${secret}`);
    assert.equal(count, 2, secret);
    assert.equal(value.text, 'token is [REDACTED] ok');
  }
});

test('leaves ordinary non-secret identifiers and URLs alone', () => {
  const input = {
    taskId: 'task-1234567890',
    url: 'https://example.com/path?page=2&sort=asc#frag',
    note: 'The public key is in the wiki',
    sk: 'short',
  };
  const { value, count } = redact(input);
  assert.deepEqual(value, input);
  assert.equal(count, 0);
});

test('redacts sensitive URL query parameters and keeps the rest of the URL', () => {
  const url = 'https://api.example.com/cb?access_token=abc123&state=xyz&api_key=sekret&x-api-key=other#done';
  const { value, count } = redact({ url });
  assert.equal(
    value.url,
    'https://api.example.com/cb?access_token=[REDACTED]&state=xyz&api_key=[REDACTED]&x-api-key=[REDACTED]#done',
  );
  assert.equal(count, 3);

  const relative = redact('GET /v1/items?password=hunter2&page=3');
  assert.equal(relative.value, 'GET /v1/items?password=[REDACTED]&page=3');
  assert.equal(relative.count, 1);
});

test('redacts credentials embedded in URL userinfo', () => {
  const { value, count } = redact({ url: 'postgres://admin:s3cr3t@db.example.com:5432/app' });
  assert.equal(value.url, 'postgres://admin:[REDACTED]@db.example.com:5432/app');
  assert.equal(count, 1);
});

test('redacts embedded JSON strings in text fields', () => {
  const embedded = JSON.stringify({
    ok: false,
    authorization: 'Bearer abc123',
    nested: { password: 'hunter2', note: 'xai-abc123DEF456' },
    list: [{ 'x-api-key': 'k' }],
  });
  const { value, count } = redact({ content: [{ type: 'text', text: `  ${embedded}  ` }] });
  const text = value.content[0].text;
  assert.ok(text.startsWith('  ') && text.endsWith('  '));
  assert.ok(!text.includes('hunter2'));
  assert.ok(!text.includes('abc123'));
  const parsed = JSON.parse(text);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.authorization, '[REDACTED]');
  assert.equal(parsed.nested.password, '[REDACTED]');
  assert.equal(parsed.nested.note, '[REDACTED]');
  assert.equal(parsed.list[0]['x-api-key'], '[REDACTED]');
  assert.equal(count, 4);
});

test('leaves embedded JSON text untouched when it holds no secrets', () => {
  const text = '{\n  "ok": true,\n  "items": [1, 2, 3]\n}';
  const input = { text };
  const { value, count } = redact(input);
  assert.equal(value.text, text, 'formatting preserved when nothing is redacted');
  assert.equal(count, 0);
});

test('redacts JSON fragments inside larger free text', () => {
  const { value, count } = redact({
    text: 'Upstream error: {"password":"hunter2","token":"abc","ok":true} see logs',
  });
  assert.equal(value.text, 'Upstream error: {"password":"[REDACTED]","token":"[REDACTED]","ok":true} see logs');
  assert.equal(count, 2);
});

test('redacts a JSON-encoded string inside a text field', () => {
  const nested = JSON.stringify(JSON.stringify({ api_key: 'sekret', ok: true }));
  const { value } = redact({ text: nested });
  assert.ok(!value.text.includes('sekret'));
  const decoded = JSON.parse(JSON.parse(value.text));
  assert.equal(decoded.api_key, '[REDACTED]');
  assert.equal(decoded.ok, true);
});

test('preserves tool schemas, including properties named api_key and password', () => {
  const trace = {
    format: 'spool/1',
    tools: [
      {
        name: 'deploy',
        description: 'Deploy with an api_key. Set password or Bearer tokens in args.',
        inputSchema: {
          type: 'object',
          properties: {
            api_key: { type: 'string', description: 'API key used for auth' },
            password: { type: 'string', minLength: 8 },
            access_token: { type: 'string' },
            nested: {
              type: 'object',
              properties: {
                refresh_token: { type: 'string' },
                authorization: { type: 'string', description: 'Bearer header value' },
              },
              required: ['refresh_token'],
            },
          },
          required: ['api_key'],
        },
      },
    ],
    calls: [
      {
        id: '1',
        name: 'deploy',
        args: { api_key: 'xai-abc123DEF456', nested: { refresh_token: 'r1' } },
      },
    ],
  };
  const { value, count } = redact(trace);
  assert.deepEqual(value.tools, trace.tools, 'tool schema must be unchanged');
  assert.equal(value.calls[0].args.api_key, '[REDACTED]');
  assert.equal(value.calls[0].args.nested.refresh_token, '[REDACTED]');
  assert.equal(count, 2);
});

test('handles own __proto__ keys safely without prototype pollution', () => {
  const input = JSON.parse('{"__proto__":{"password":"hunter2","safe":"yes"},"keep":"ok"}');
  const { value, count } = redact(input);

  assert.equal(Object.getPrototypeOf(value), Object.prototype);
  assert.equal({}.password, undefined);
  assert.ok(Object.prototype.hasOwnProperty.call(value, '__proto__'));
  assert.equal(value.__proto__.password, '[REDACTED]');
  assert.equal(value.__proto__.safe, 'yes');
  assert.equal(value.keep, 'ok');
  assert.equal(count, 1);
  assert.ok(JSON.stringify(value).includes('"__proto__"'));

  const withSensitiveProto = JSON.parse('{"__proto__":{"api_key":"sekret"}}');
  const result = redact(withSensitiveProto);
  assert.equal(Object.getPrototypeOf(result.value), Object.prototype);
  assert.equal(Object.prototype.api_key, undefined);
  assert.ok(!JSON.stringify(result.value).includes('sekret'));
});

test('is idempotent: second pass makes no changes and counts zero', () => {
  const input = {
    password: 'p',
    url: 'https://x.test/?token=abc&ok=1',
    headers: { Authorization: 'Bearer abc123', 'X-API-Key': 'xai-abc123DEF456' },
    text: JSON.stringify({ note: 'Bearer zzz999', nested: { secret: 's' } }),
    prose: 'Use Basic dXNlcjpwYXNz or api_key=literal (not a query).',
    fragment: 'Error: {"password":"hunter2"}',
    safe: ['hello', 42, null],
  };
  const first = redact(input);
  const second = redact(first.value);

  assert.ok(first.count > 0);
  assert.deepEqual(second.value, first.value);
  assert.equal(second.count, 0);
});

test('counts each redacted value or token occurrence', () => {
  const { value, count } = redact({
    a: 'xai-abc123DEF456 and xai-zzz999YYY000',
    b: [{ password: 'p' }, { password: 'q' }],
    c: 'https://x.test/?token=one&password=two',
  });
  assert.equal(count, 6);
  assert.equal(value.c, 'https://x.test/?token=[REDACTED]&password=[REDACTED]');
});

test('masks env-style credential assignments in free text and preserves quoting', () => {
  const input =
    'Env: XAI_API_KEY=fixture; export OPENAI_API_KEY="a value" GH_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz PASSWORD=\'s3cr3t value\'\n' +
    'CLIENT_SECRET = "sekret" and DB_PASSWORD=hunter2, PASSWORD="" stays';
  const { value, count } = redact({ text: input });
  assert.equal(
    value.text,
    'Env: XAI_API_KEY=[REDACTED]; export OPENAI_API_KEY="[REDACTED]" GH_TOKEN=[REDACTED] PASSWORD=\'[REDACTED]\'\n' +
      'CLIENT_SECRET = "[REDACTED]" and DB_PASSWORD=[REDACTED], PASSWORD="" stays',
  );
  assert.equal(count, 6);
  assert.deepEqual(redact(value), { value, count: 0 });
});

test('leaves non-secret env-style assignments and Grok parameters alone', () => {
  const text = 'max_tokens=2048 token_count=12 TOKEN_COUNT=3 PASSWORD_HINT=pet API_KEY_ID=public SORT_KEY=name';
  const { value, count } = redact({ text });
  assert.equal(value.text, text);
  assert.equal(count, 0);
});

test('masks credentials in structured environment maps and nonstandard authorization tokens', () => {
  const input = {
    env: { XAI_API_KEY: 'fixture', GH_TOKEN: 'fixture', DB_PASSWORD: 'fixture', xai_api_key: 'fixture' },
    headers: 'Authorization: Bearer odd+prefix%fixture=tail\nSet-Cookie: id=fixture; Path=/',
    ordinary: { max_tokens: 90, next_page_token: 'next', PASSWORD_HINT: 'hint', API_KEY_ID: 'id' },
    schema: { properties: { XAI_API_KEY: { type: 'string', default: 'fixture' } } },
  };
  const { value, count } = redact(input);
  assert.doesNotMatch(JSON.stringify(value), /fixture/);
  assert.equal(count, 7);
  assert.deepEqual(value.ordinary, input.ordinary);
  assert.deepEqual(value.schema.properties.XAI_API_KEY, { type: 'string' });
  assert.deepEqual(redact(value), { value, count: 0 });
});

test('handles empty values, null, primitives and roots defensively', () => {
  assert.deepEqual(redact(null), { value: null, count: 0 });
  assert.deepEqual(redact(42), { value: 42, count: 0 });
  assert.deepEqual(redact(undefined), { value: undefined, count: 0 });
  assert.deepEqual(redact([1, 'plain', true]), { value: [1, 'plain', true], count: 0 });
  assert.deepEqual(redact('[REDACTED]'), { value: '[REDACTED]', count: 0 });
  assert.deepEqual(redact({ password: '', token: null }), { value: { password: '', token: null }, count: 0 });
  assert.equal(redact('Bearer abc123').value, 'Bearer [REDACTED]');
  assert.equal(redact('xai-abc123DEF456').value, '[REDACTED]');
});

test('bounds depth and survives cyclic input', () => {
  let deep = { leaf: 'ok' };
  for (let i = 0; i < 90; i++) deep = { next: deep };
  const res = redact(deep);
  assert.ok(res.count > 0, 'values beyond max depth are masked');
  assert.doesNotThrow(() => JSON.stringify(res.value));

  let depth40 = { password: 'secret' };
  for (let i = 0; i < 39; i++) depth40 = { next: depth40 };
  const normal = redact(depth40);
  assert.equal(normal.count, 1);
  assert.ok(!JSON.stringify(normal.value).includes('secret'));

  const cyclic = { name: 'loop' };
  cyclic.self = cyclic;
  const cycleResult = redact(cyclic);
  assert.equal(cycleResult.value.name, 'loop');
  assert.equal(cycleResult.value.self, '[REDACTED]');
  assert.equal(cycleResult.count, 1);
});

test('handles realistic MCP result with mixed structured and text content', () => {
  const trace = {
    format: 'spool/1',
    redactions: 0,
    calls: [
      {
        id: '1',
        name: 'get_build',
        args: { api_key: 'xai-live-1234567890ABCDEF', filter: 'main' },
        result: {
          content: [
            { type: 'text', text: 'Build #42 failed; see https://ci.test/log?token=logtok123&line=9' },
            {
              type: 'text',
              text: JSON.stringify({ logs: ['Authorization: Bearer abc123xyz'], cursor: null }),
            },
          ],
          structuredContent: {
            status: 'failed',
            handler: { password: 'dbpass', cookie: 'sid=1' },
            headers: { authorization: 'Basic dXNlcjpwYXNz', 'x-api-key': 'other' },
          },
          isError: true,
        },
      },
    ],
  };
  const { value, count } = redact(trace);
  const json = JSON.stringify(value);
  for (const leak of ['xai-live-1234567890ABCDEF', 'logtok123', 'abc123xyz', 'dbpass', 'sid=1', 'dXNlcjpwYXNz', 'other']) {
    assert.ok(!json.includes(leak), `leaked ${leak}`);
  }
  assert.equal(value.calls[0].args.filter, 'main');
  assert.equal(value.calls[0].result.structuredContent.status, 'failed');
  assert.equal(value.calls[0].result.isError, true);
  assert.equal(value.calls[0].result.content[0].text, 'Build #42 failed; see https://ci.test/log?token=[REDACTED]&line=9');
  assert.ok(count >= 7);
});
