/**
 * EDUCATIONAL AND ENTERTAINMENT PURPOSES ONLY
 *
 * This software is provided for educational, research, and entertainment purposes only.
 * It is not affiliated with, endorsed by, or sponsored by Anthropic PBC.
 * Use at your own risk. No warranties provided. Users are solely responsible for
 * ensuring compliance with Anthropic's Terms of Service and all applicable laws.
 *
 * Copyright (c) 2025 - Licensed under MIT License
 */

/**
 * Token management - save, load, and refresh tokens
 */

import fs from 'fs/promises';
import type { OAuthTokens } from './types.js';
import { refreshAccessToken } from './oauth.js';

const TOKEN_FILE = '.oauth-tokens.json';

/**
 * Save tokens to file
 */
export async function saveTokens(tokens: OAuthTokens): Promise<void> {
  // Write then rename so a concurrent reader (the router, while `reauth` runs in
  // another process) never sees a truncated file. The PID keeps the temporary
  // name unique per process.
  const temporaryFile = `${TOKEN_FILE}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify(tokens, null, 2), 'utf-8');
  await fs.rename(temporaryFile, TOKEN_FILE);
  console.log(`✅ Tokens saved to ${TOKEN_FILE}`);
}

/**
 * Load tokens from file
 */
export async function loadTokens(): Promise<OAuthTokens | null> {
  try {
    const content = await fs.readFile(TOKEN_FILE, 'utf-8');
    return JSON.parse(content) as OAuthTokens;
  } catch {
    return null;
  }
}

/**
 * Check if token is expired (with 5 minute buffer)
 */
export function isTokenExpired(tokens: OAuthTokens): boolean {
  if (!tokens.expires_at) {
    return true;
  }

  const buffer = 5 * 60 * 1000; // 5 minutes
  return Date.now() >= tokens.expires_at - buffer;
}

/**
 * The long-lived OAuth token from CLAUDE_CODE_OAUTH_TOKEN (the same variable
 * name Claude Code reads), or undefined when it is unset or blank.
 *
 * This is read on every call rather than cached, so it stays a plain function
 * of the environment; nothing else depends on it being stable.
 */
export function getEnvAccessToken(): string | undefined {
  const token = process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
  return token ? token : undefined;
}

/**
 * Get valid access token, refreshing if necessary
 */
export async function getValidAccessToken(): Promise<string> {
  // A token from the environment has no refresh token and no known expiry, so
  // there is nothing to refresh against; the token file is skipped entirely
  // rather than consulted as a fallback, so that a stale file can never
  // silently replace the credential the operator chose.
  const envAccessToken = getEnvAccessToken();
  if (envAccessToken !== undefined) {
    return envAccessToken;
  }

  const tokens = await loadTokens();

  if (!tokens) {
    throw new Error('No tokens found. Please run OAuth flow first: npm run oauth');
  }

  if (isTokenExpired(tokens)) {
    console.log('🔄 Token expired, refreshing...');
    const newTokens = await refreshAccessToken(tokens.refresh_token);

    // Preserve refresh token if not returned
    if (!newTokens.refresh_token) {
      newTokens.refresh_token = tokens.refresh_token;
    }

    await saveTokens(newTokens);
    console.log('✅ Token refreshed');
    return newTokens.access_token;
  }

  return tokens.access_token;
}
