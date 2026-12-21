import { describe, expect, it, vi } from 'vitest';

import { runCommand, runCommandResult } from './exec';

// Print each argument as JSON, so quotes in an argument are visible.
const echoArgs = [
  process.execPath,
  '-e',
  'process.stdout.write(JSON.stringify(process.argv.slice(1)))',
];

describe('exec verbatimArgs (#105)', () => {
  it('strips matching outer quotes from argv arguments by default', async () => {
    const { stdout } = await runCommandResult(
      [...echoArgs, '"a"', "''b''", 'c'],
      false,
      { timeoutMs: 5000 },
    );
    expect(JSON.parse(stdout)).toEqual(['a', 'b', 'c']);
  });

  it('passes argv arguments as given with verbatimArgs', async () => {
    const { stdout } = await runCommandResult(
      [...echoArgs, '"a"', "''b''", ''],
      false,
      { timeoutMs: 5000, verbatimArgs: true },
    );
    expect(JSON.parse(stdout)).toEqual(['"a"', "''b''", '']);
  });

  it('runCommand passes verbatimArgs through', async () => {
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    try {
      const code = await runCommand([...echoArgs, '"a"'], false, {
        stdio: 'pipe',
        verbatimArgs: true,
      });
      expect(code).toBe(0);
      expect(write).toHaveBeenCalledWith('["\\"a\\""]\n');
    } finally {
      write.mockRestore();
    }
  });
});
