import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Exercise the local release fixture through an SDK stdio client.
 * Calls are grouped into parallel read batches to produce real overlapping spans.
 * @param {string} command Executable used to start the server.
 * @param {string[]} args Executable arguments.
 * @returns {Promise<Array<{name: string, args: object, result: object}>>}
 */
export async function runSession(command, args) {
  const client = new Client({ name: 'release-bot', version: '1.0-demo' });
  const transport = new StdioClientTransport({ command, args });
  const calls = [];
  let completionOrder = 0;

  const call = async (name, input) => {
    const record = { name, args: input, result: undefined, completedOrder: 0 };
    calls.push(record);
    const result = await client.callTool({ name, arguments: input });
    record.result = result;
    record.completedOrder = ++completionOrder;
    return result;
  };

  try {
    await client.connect(transport);
    await client.listTools();
    await call('get_repo', { repo: 'acme/parcel' });

    await Promise.all([
      call('build_check', { build_id: 'ci-8842' }),
      call('region_health', { region: 'us-east-1' }),
    ]);

    const dependencyArgs = { package: '@acme/queue-kit', version: '4.3.1' };
    await call('check_dependency', dependencyArgs);
    await delay(90);
    await call('check_dependency', dependencyArgs);

    await Promise.all([
      call('get_logs', { build_id: 'ci-8842', limit: 6 }),
      call('deploy_status', { release_id: 'rel-2.8.0-rc3' }),
    ]);

    await call('get_release_notes', { release_id: 'rel-2.8.0-rc3' });
    await call('verify_access', {
      actor: 'release-bot',
      access_token: 'synthetic_demo_token_not_a_credential',
    });
    await call('validate_target', {
      release_id: 'rel-2.8.0-rc3',
      target: 'prod-us-east-1',
      version: '2.8.0',
    });

    return calls;
  } finally {
    await client.close();
  }
}
