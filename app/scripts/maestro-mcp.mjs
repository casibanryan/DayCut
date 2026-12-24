/** Starts Maestro's MCP server for Claude Code, without needing Maestro on the PATH. Used by .mcp.json. */
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { findJava, windows } from './android.mjs';

const maestro = join(homedir(), '.maestro', 'bin', windows ? 'maestro.bat' : 'maestro');
const env = { ...process.env, JAVA_HOME: findJava(), MAESTRO_CLI_NO_ANALYTICS: '1' };
spawn(`"${maestro}" mcp`, { env, stdio: 'inherit', shell: true }).on('exit', (code) => process.exit(code ?? 1));
