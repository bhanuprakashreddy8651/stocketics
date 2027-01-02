import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const files = [];

async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await collect(path);
    else files.push(path);
  }
}

await collect(root);
const findings = [];
for (const file of files) {
  const content = await readFile(file, 'utf8');
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content)) findings.push(`${file}: private key block`);
  if (/\bsb_secret_[A-Za-z0-9_-]{12,}/.test(content)) findings.push(`${file}: Supabase secret key`);
  if (/\bAKIA[0-9A-Z]{16}\b/.test(content)) findings.push(`${file}: AWS access key`);
  if (/\b(?:admin123|manager123|hr123|employee123|teamlead123)\b/i.test(content)) {
    findings.push(`${file}: known demo credential`);
  }
  // Starting only at the beginning of a run keeps this fast on large files.
  for (const token of content.match(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g) || []) {
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      if (payload.role === 'service_role') findings.push(`${file}: Supabase service-role JWT`);
    } catch { /* Other dotted application strings are not JWTs. */ }
  }
}

if (findings.length) {
  console.error('Production bundle secret scan failed:');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exitCode = 1;
} else {
  console.log(`Production bundle secret scan passed (${files.length} files scanned).`);
}
