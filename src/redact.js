/**
 * Best-effort recursive secret masking for local MCP debug traces.
 *
 * redact(value) returns { value, count } where value is a new JSON-compatible
 * structure with detected secrets replaced by the literal "[REDACTED]" and
 * count is the number of replacements made. The input is never mutated.
 *
 * No dependencies; safe in browsers and Node.js. Purely local: no network or
 * filesystem access. This is defense in depth, not a guarantee: secrets in
 * unrecognized shapes or unknown token formats can pass through.
 */

const MARK = '[REDACTED]';
const MAX_DEPTH = 64;

// Keys are compared after lowercasing and stripping non-alphanumerics, so
// api_key, apiKey and API-KEY all normalize to "apikey".
const SENSITIVE_KEYS = new Set([
  // passwords / passcodes
  'password', 'passwords', 'passwd', 'passphrase', 'passcode',
  // auth headers and tokens
  'auth', 'authorization', 'proxyauthorization', 'wwwauthenticate', 'authheader',
  'xauth', 'xauthtoken', 'xaccesstoken',
  'token', 'accesstoken', 'refreshtoken', 'idtoken', 'authtoken', 'bearertoken',
  'oauthtoken', 'apitoken', 'sessiontoken', 'csrftoken', 'xsrftoken', 'jwt',
  'sessionid',
  // API keys, credentials and secrets
  'apikey', 'apikeys', 'xapikey', 'apisecret', 'secret', 'secrets', 'secretkey',
  'clientsecret', 'privatekey', 'credentials', 'credential',
  'accesskey', 'accesskeyid', 'secretaccesskey', 'awsaccesskeyid',
  // cookies
  'cookie', 'cookies', 'setcookie',
]);

// JSON Schema keywords used to recognize a "properties" map so that schema
// property names (e.g. a property literally named api_key) are preserved.
const SCHEMA_HINTS = new Set([
  'type', 'properties', 'items', 'prefixItems', 'additionalProperties',
  'patternProperties', 'unevaluatedProperties', '$ref', '$defs', 'definitions',
  'anyOf', 'oneOf', 'allOf', 'not', 'if', 'then', 'else', 'enum', 'const',
  'description', 'title', 'format', 'default', 'examples', 'required',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
  'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'uniqueItems',
  'contains', 'minContains', 'maxContains', 'minProperties', 'maxProperties',
  'dependentRequired', 'dependencies', 'propertyNames', 'readOnly', 'writeOnly',
  'deprecated', 'contentEncoding', 'contentMediaType', 'nullable',
  'discriminator', 'xml', 'externalDocs',
]);

const SCHEMA_MAP_KEYS = new Set(['properties', 'defs', 'definitions']);
const SCHEMA_TYPE_WORDS = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array', 'null']);

// Well-known token shapes. Prefix-anchored to limit false positives.
const TOKEN_PATTERNS = [
  /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}/g, // JWT
  /\bxai-[A-Za-z0-9_-]{6,}/g, // xAI
  /\bsk-[A-Za-z0-9_-]{6,}/g, // OpenAI / Anthropic style
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{6,}/g, // Stripe
  /\bgh[pousr]_[A-Za-z0-9]{10,}/g, // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{10,}/g, // GitHub fine-grained PAT
  /\bglpat-[A-Za-z0-9_-]{10,}/g, // GitLab PAT
  /\bxox[abprs]-[A-Za-z0-9-]{8,}/g, // Slack
  /\bAIza[0-9A-Za-z_-]{20,}/g, // Google API key
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS access key id
  /\bnpm_[A-Za-z0-9]{10,}/g, // npm
  /\bpypi-[A-Za-z0-9_-]{10,}/g, // PyPI
  /\bhf_[A-Za-z0-9]{10,}/g, // Hugging Face
  /\bgsk_[A-Za-z0-9]{10,}/g, // Groq
  /\bpplx-[A-Za-z0-9_-]{10,}/g, // Perplexity
  /\bdop_v1_[a-f0-9]{10,}/g, // DigitalOcean
  /\bSG\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // SendGrid
];

// "Bearer <token>" / "Basic <base64>" in free text or header-like strings.
const AUTH_SCHEME_RE = /\b(Bearer|Basic)[ \t]+([A-Za-z0-9._~+/=-]+)/gi;
const HEADER_RE = /^([ \t]*(?:proxy-authorization|authorization|x-api-key|x-auth-token|cookie|set-cookie)[ \t]*:[ \t]*)([^\r\n]+)/gim;

// Sensitive query parameters in URLs or query-like strings.
const QUERY_PARAM_RE = /([?&](?:access[-_]?token|refresh[-_]?token|id[-_]?token|token|api[-_]?key|apikey|x[-_]?api[-_]?key|key|password|passwd|passphrase|secret|client[-_]?secret|auth|authorization|signature|sig|session|session[-_]?id)=)([^&#\s"'<>]+)/gi;

// user:password@host in URLs.
const USERINFO_RE = /(\/\/[^/\s:@]+:)([^/\s@]+)(@)/g;

// Env-style KEY=value assignments in free text, including `export KEY="..."`.
// The key must end in a sensitive word; the value may be quoted or bare.
const ENV_ASSIGN_RE = /(^|[\s;,(])(export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*("(?:\\.|[^"\\])*"|'[^']*'|[^\s"'`,;&]+)/g;

// Fallback for JSON-looking fragments inside text that is not valid JSON as a
// whole (e.g. "Error: {\"password\":\"hunter2\"}"). Whole JSON strings are
// parsed and walked structurally instead.
const JSON_KEY_SRC = 'passwords?|passwd|passphrase|passcode|authorization|auth|api[-_]?key|apikey|x[-_]?api[-_]?key|cookies?|set-cookie|access[-_]?token|refresh[-_]?token|id[-_]?token|token|secrets?|client[-_]?secret|session[-_]?id|sessiontoken|credentials?';
const JSON_KV_RE = new RegExp(`("(?:${JSON_KEY_SRC})"[ \\t]*:[ \\t]*)"((?:\\\\.|[^"\\\\])*)"`, 'gi');

/**
 * @param {unknown} value
 * @returns {{ value: unknown, count: number }}
 */
export function redact(value) {
  const state = { count: 0 };
  const result = walk(value, { depth: 0, seen: new WeakSet() }, state);
  return { value: result, count: state.count };
}

function normalizeKey(key) {
  return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveKey(key) {
  if (SENSITIVE_KEYS.has(normalizeKey(key))) return true;
  // Environment dumps can be structured maps as well as shell output. Keep
  // ordinary parameters such as next_page_token and max_tokens usable.
  return (/^[A-Z][A-Z0-9_]*_[A-Z0-9]+$/.test(key) && isSensitiveEnvName(key)) ||
    /[_-](?:api[_-]?key|password|private[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token)$/i.test(key);
}

function isSensitiveEnvName(name) {
  const norm = normalizeKey(name);
  for (const suffix of SENSITIVE_KEYS) {
    if (norm.endsWith(suffix)) return true;
  }
  return false;
}

function setOwn(target, key, value) {
  // defineProperty keeps an own "__proto__" key as data instead of changing
  // the prototype of the output object.
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function looksLikeSchemaMap(value) {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  if (keys.length === 0) return false;
  return keys.every((key) => {
    const entry = value[key];
    if (typeof entry === 'boolean') return true;
    if (!isPlainObject(entry)) return false;
    const entryKeys = Object.keys(entry);
    return entryKeys.length === 0 || entryKeys.some((k) => SCHEMA_HINTS.has(k));
  });
}

function redactSensitiveValue(value, state) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' && (value === '' || value === MARK)) return value;
  state.count++;
  return MARK;
}

function walk(value, ctx, state) {
  if (ctx.depth > MAX_DEPTH) {
    state.count++;
    return MARK;
  }
  if (typeof value === 'string') {
    return sanitizeString(value, ctx, state);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (ctx.seen.has(value)) {
    // Cycles are not valid JSON; never recurse forever.
    state.count++;
    return MARK;
  }
  ctx.seen.add(value);
  try {
    if (Array.isArray(value)) {
      const out = new Array(value.length);
      const childCtx = { depth: ctx.depth + 1, seen: ctx.seen };
      for (let i = 0; i < value.length; i++) {
        out[i] = walk(value[i], childCtx, state);
      }
      return out;
    }

    const out = {};
    const childCtx = { depth: ctx.depth + 1, seen: ctx.seen };
    for (const key of Object.keys(value)) {
      const child = value[key];
      const norm = normalizeKey(key);

      // A schema's property map maps arbitrary property names to schemas;
      // preserve those names instead of treating them as secret-bearing keys.
      if (SCHEMA_MAP_KEYS.has(norm) && isPlainObject(child) && looksLikeSchemaMap(child)) {
        const map = {};
        for (const name of Object.keys(child)) {
          let schema = child[name];
          if (isSensitiveKey(name) && isPlainObject(schema)) {
            schema = { ...schema };
            for (const annotation of ['default', 'examples', 'example', 'const', 'enum']) {
              if (!Object.hasOwn(schema, annotation)) continue;
              // Preserve types and required field names, but drop possible
              // credential literals shipped inside the tool definition.
              delete schema[annotation];
              state.count++;
            }
          }
          setOwn(map, name, walk(schema, childCtx, state));
        }
        setOwn(out, key, map);
        continue;
      }

      if (isSensitiveKey(key)) {
        setOwn(out, key, redactSensitiveValue(child, state));
      } else {
        setOwn(out, key, walk(child, childCtx, state));
      }
    }
    return out;
  } finally {
    ctx.seen.delete(value);
  }
}

function sanitizeString(str, ctx, state) {
  if (str === '' || str === MARK) return str;

  const trimmed = str.trim();
  const lead = str.slice(0, str.length - str.trimStart().length);
  const tail = str.slice(str.trimEnd().length);

  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];

    // Embedded JSON object/array in a text field: walk it structurally.
    if ((first === '{' && last === '}') || (first === '[' && last === ']')) {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = undefined;
      }
      if (parsed !== null && typeof parsed === 'object') {
        const before = state.count;
        const inner = walk(parsed, { depth: ctx.depth + 1, seen: ctx.seen }, state);
        if (state.count !== before) return lead + JSON.stringify(inner) + tail;
        return str;
      }
    } else if (first === '"' && last === '"') {
      // A JSON-encoded string whose decoded content may itself hold secrets.
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = undefined;
      }
      if (typeof parsed === 'string') {
        const before = state.count;
        const inner = sanitizeString(parsed, { depth: ctx.depth + 1, seen: ctx.seen }, state);
        if (state.count !== before) return lead + JSON.stringify(inner) + tail;
        return str;
      }
    }
  }

  return redactText(str, state);
}

function redactText(text, state) {
  let out = text;

  out = out.replace(HEADER_RE, (match, prefix, val) => {
    const scheme = /^(Bearer|Basic)[ \t]+(.+)$/i.exec(val.trim());
    if (!val.trim() || val.trim() === MARK || scheme?.[2] === MARK) return match;
    state.count++;
    return prefix + (scheme ? scheme[1] + ' ' : '') + MARK;
  });

  out = out.replace(JSON_KV_RE, (match, prefix, val) => {
    if (val === '' || val === MARK) return match;
    if (SCHEMA_TYPE_WORDS.has(val.toLowerCase())) return match;
    state.count++;
    return `${prefix}"${MARK}"`;
  });

  out = out.replace(ENV_ASSIGN_RE, (match, lead, exp, key, rawVal) => {
    if (!isSensitiveEnvName(key)) return match;
    const quote = rawVal[0] === '"' || rawVal[0] === "'" ? rawVal[0] : '';
    const inner = quote ? rawVal.slice(1, -1) : rawVal;
    if (inner === '' || inner === MARK) return match;
    state.count++;
    const prefix = match.slice(0, match.length - rawVal.length);
    return prefix + (quote ? quote + MARK + quote : MARK);
  });

  out = out.replace(AUTH_SCHEME_RE, (match, scheme, token, index) => {
    // Preserve common prose in tool descriptions, but mask even short or
    // lowercase values in an explicitly named Authorization header.
    if (/^(authentication|auth|headers?|tokens?|credentials?)$/i.test(token) &&
      !/authorization:\s*$/i.test(out.slice(Math.max(0, index - 32), index))) return match;
    state.count++;
    return `${scheme} ${MARK}`;
  });

  for (const pattern of TOKEN_PATTERNS) {
    out = out.replace(pattern, () => {
      state.count++;
      return MARK;
    });
  }

  out = out.replace(QUERY_PARAM_RE, (match, prefix, val) => {
    if (val === MARK) return match;
    state.count++;
    return `${prefix}${MARK}`;
  });

  out = out.replace(USERINFO_RE, (match, prefix, secret, at) => {
    if (secret === MARK) return match;
    state.count++;
    return `${prefix}${MARK}${at}`;
  });

  return out;
}
