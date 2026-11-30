import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

for (const envFileName of ['.env.local', '.env']) {
  const envFilePath = fileURLToPath(new URL(`../${envFileName}`, import.meta.url));
  let envFile;
  try {
    envFile = readFileSync(envFilePath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  for (const line of (envFile || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;

    let value = match[2];
    if (value.startsWith('"') && value.endsWith('"')) {
      value = JSON.parse(value);
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    process.env[match[1]] = value;
  }
}
