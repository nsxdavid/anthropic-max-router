#!/usr/bin/env node

/**
 * Re-run the OAuth flow inside a running container.
 *
 * The router re-reads .oauth-tokens.json on every request, so overwriting the
 * file is enough and the service does not need a restart. The old token file is
 * only replaced after a successful exchange, so a failed or aborted flow leaves
 * the existing token untouched.
 */

import readline from 'readline';
import { startOAuthFlow, exchangeCodeForTokens } from './oauth.js';
import { saveTokens } from './token-manager.js';

const readlineInterface = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function askQuestion(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    readlineInterface.question(prompt, resolve);
  });
}

try {
  const { code, verifier, state } = await startOAuthFlow(askQuestion);

  console.log('\n🔄 Exchanging for tokens...\n');
  const tokens = await exchangeCodeForTokens(code, verifier, state);
  await saveTokens(tokens);

  console.log('✅ Authentication successful!\n');
} finally {
  // Without this the open readline handle keeps the process alive forever,
  // which would swallow both success and failure exits.
  readlineInterface.close();
}
