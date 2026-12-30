import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({
  name: 'release-tools',
  version: '1.0',
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function register(name, description, schema, handler) {
  server.registerTool(name, { description, inputSchema: schema.shape }, handler);
}

register(
  'get_repo',
  'Summarize the fictional repository release branch.',
  z.object({ repo: z.string() }),
  async ({ repo }) => {
    await wait(115);
    return {
      content: [{ type: 'text', text: `${repo}: release/2.8 is clean at a14c9e2.` }],
      structuredContent: { repo, branch: 'release/2.8', commit: 'a14c9e2', dirty: false },
    };
  },
);

register(
  'build_check',
  'Read the latest CI build summary.',
  z.object({ build_id: z.string() }),
  async ({ build_id }) => {
    await wait(610);
    return {
      content: [{ type: 'text', text: `${build_id} passed: 428 tests, 0 failures.` }],
      structuredContent: { build_id, status: 'passed', tests: 428, failures: 0 },
    };
  },
);

register(
  'region_health',
  'Check deployment capacity in a region.',
  z.object({ region: z.string() }),
  async ({ region }) => {
    await wait(205);
    return {
      content: [{ type: 'text', text: `${region}: healthy, capacity 72%.` }],
      structuredContent: { region, status: 'healthy', capacity_percent: 72 },
    };
  },
);

let dependencyAttempts = 0;
register(
  'check_dependency',
  'Check whether the release dependency mirror is ready.',
  z.object({ package: z.string(), version: z.string() }),
  async ({ package: packageName, version }) => {
    const first = ++dependencyAttempts === 1;
    await wait(first ? 285 : 135);
    if (first) {
      return {
        isError: true,
        content: [{
          type: 'text',
          text: 'Dependency mirror timed out while refreshing index; retry this exact check once.',
        }],
        structuredContent: {
          code: 'DEPENDENCY_MIRROR_TIMEOUT',
          package: packageName,
          version,
          cause: 'mirror cache refresh exceeded 250ms',
          retryable: true,
        },
      };
    }
    return {
      content: [{ type: 'text', text: `${packageName}@${version} is available from the mirror.` }],
      structuredContent: { package: packageName, version, status: 'available' },
    };
  },
);

register(
  'get_logs',
  'Fetch a compact release-window log summary.',
  z.object({ build_id: z.string(), limit: z.number().int().min(1).max(20) }),
  async ({ build_id, limit }) => {
    await wait(470);
    return {
      content: [{ type: 'text', text: `${build_id}: ${limit} lines; no error signatures, 2 benign cache misses.` }],
      structuredContent: {
        build_id,
        lines: limit,
        errors: 0,
        warnings: ['cache miss on warmup', 'worker reused connection'],
      },
    };
  },
);

register(
  'deploy_status',
  'Inspect the current staged deployment.',
  z.object({ release_id: z.string() }),
  async ({ release_id }) => {
    await wait(315);
    return {
      content: [{ type: 'text', text: `${release_id}: staged in us-east-1; no production traffic shifted.` }],
      structuredContent: { release_id, status: 'staged', regions: ['us-east-1'], traffic_percent: 0 },
    };
  },
);

register(
  'get_release_notes',
  'Read the short changelog summary for a release.',
  z.object({ release_id: z.string() }),
  async ({ release_id }) => {
    await wait(95);
    return {
      content: [{ type: 'text', text: `${release_id}: fixes queue recovery and reduces duplicate webhook delivery.` }],
      structuredContent: { release_id, items: 2, breaking_changes: false },
    };
  },
);

register(
  'verify_access',
  'Verify a synthetic release credential without returning its value.',
  z.object({ actor: z.string(), access_token: z.string() }),
  async ({ actor }) => {
    await wait(105);
    return {
      content: [{ type: 'text', text: `${actor} has the fictional deploy:write role.` }],
      structuredContent: { actor, role: 'deploy:write', valid: true },
    };
  },
);

register(
  'validate_target',
  'Validate that a release target accepts the requested artifact version.',
  z.object({ release_id: z.string(), target: z.string(), version: z.string() }),
  async ({ release_id, target, version }) => {
    await wait(330);
    return {
      isError: true,
      content: [{
        type: 'text',
        text: `Target ${target} is pinned to 2.7.4; ${release_id} requests ${version}. Update the target pin before rollout.`,
      }],
      structuredContent: {
        code: 'TARGET_VERSION_MISMATCH',
        release_id,
        target,
        requested: version,
        pinned: '2.7.4',
        action: 'update_target_pin',
      },
    };
  },
);

await server.connect(new StdioServerTransport());
