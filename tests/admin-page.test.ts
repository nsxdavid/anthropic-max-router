import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { startTestRouter, TestRouter } from './helpers/test-router.js';

const ROUTER_API_KEY = 'test-router-key';

function basicPassword(password: string): Record<string, string> {
  return { authorization: `Basic ${Buffer.from(`admin:${password}`).toString('base64')}` };
}

const ADMIN_PASSWORD = basicPassword(ROUTER_API_KEY);

function upstreamJsonResponse(): Response {
  return new Response(
    JSON.stringify({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content: [{ type: 'text', text: 'Hello' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 3, output_tokens: 1 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

function messageRequest(): Record<string, unknown> {
  return {
    model: 'claude-sonnet-4-5',
    max_tokens: 8,
    messages: [{ role: 'user', content: 'hello' }],
  };
}

function readKeyFile(): string {
  return readFileSync('.router-keys.json', 'utf-8');
}

function formHeaders(): Record<string, string> {
  return { 'content-type': 'application/x-www-form-urlencoded' };
}

/** Sends a form to the admin page; it carries whatever fields are given and nothing else. */
function postAdminForm(
  router: TestRouter,
  path: string,
  fields: Record<string, string>,
  password: Record<string, string> = ADMIN_PASSWORD
) {
  return router.request('POST', path, {
    headers: { ...password, ...formHeaders() },
    body: new URLSearchParams(fields).toString(),
  });
}

/** The token that every form on the page carries, as the page gives it. */
function readFormToken(page: string): string {
  const match = /name="form-token" value="([0-9a-f]{64})"/.exec(page);
  assert.notEqual(match, null, 'The page carries no form token.');
  return (match as RegExpExecArray)[1];
}

/** Sends a form the way a browser does: with the token of the page the form is on. */
async function submitAdminForm(router: TestRouter, path: string, fields: Record<string, string>) {
  const page = await router.request('GET', '/admin', { headers: ADMIN_PASSWORD });
  const formToken = readFormToken(page.body);
  return postAdminForm(router, path, { ...fields, 'form-token': formToken });
}

/** The plain key as the page shows it once, right after it has been issued. */
function readIssuedKey(page: string): string {
  const match = /<code>([1-9A-HJ-NP-Za-km-z]{20})<\/code>/.exec(page);
  assert.notEqual(match, null, 'The page does not show the issued key.');
  return (match as RegExpExecArray)[1];
}

describe('Admin page at /admin with ROUTER_API_KEY set', () => {
  let router: TestRouter;
  let acmeKey: string;
  let hostileKey: string;

  before(async () => {
    router = await startTestRouter({ routerApiKey: ROUTER_API_KEY });
  });

  after(async () => {
    await router.close();
  });

  it('answers 401 to /admin without the right password', async () => {
    for (const headers of [{}, basicPassword('not-the-key')]) {
      const response = await router.request('GET', '/admin', { headers });

      assert.equal(response.status, 401);
      assert.match(response.headers['www-authenticate'] as string, /^Basic /);
    }
  });

  it('refuses a POST without the token of the admin page with 403 and issues no key', async () => {
    // A page of another site can send a form with the visitor's saved login, but it cannot read
    // the admin page for the token, so its forms arrive without one or with a made-up one.
    for (const fields of [
      { 'client-name': 'acme' },
      { 'client-name': 'acme', 'form-token': '0'.repeat(64) },
    ] as Record<string, string>[]) {
      const response = await postAdminForm(router, '/admin/keys', fields);

      assert.equal(response.status, 403);
    }
    // The file is written when the first key is issued, so there is none yet.
    assert.ok(!existsSync('.router-keys.json'));
  });

  it('refuses an empty client name with 400', async () => {
    // The second body has no client name field at all.
    for (const fields of [{ 'client-name': '   ' }, {}] as Record<string, string>[]) {
      const response = await submitAdminForm(router, '/admin/keys', fields);

      assert.equal(response.status, 400);
    }
    assert.ok(!existsSync('.router-keys.json'));
  });

  it('issues a key over the admin route that then works on /v1/messages', async () => {
    const response = await submitAdminForm(router, '/admin/keys', { 'client-name': 'acme' });

    assert.equal(response.status, 201);
    assert.equal(response.headers['cache-control'], 'no-store');
    acmeKey = readIssuedKey(response.body);
    // Only a hash of the key is kept.
    assert.ok(!readKeyFile().includes(acmeKey));

    router.queueResponse(upstreamJsonResponse());
    const forwarded = await router.post('/v1/messages', messageRequest(), { 'x-api-key': acmeKey });

    assert.equal(forwarded.status, 200);
    await router.waitForRecordedRequests(1);
    assert.deepEqual(Object.keys(JSON.parse(router.readUsageFile())), ['acme']);
  });

  it('lists the keys newest first, with escaped names and without the keys', async () => {
    // Whoever holds the admin page chooses the names, so a name is written to be run as a
    // script by the browser of the admin; the page must show it as text.
    const hostileName = '<script>alert(1)</script>';
    const issued = await submitAdminForm(router, '/admin/keys', { 'client-name': hostileName });
    hostileKey = readIssuedKey(issued.body);

    const response = await router.request('GET', '/admin', { headers: ADMIN_PASSWORD });

    assert.equal(response.status, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    // The page may not be framed by another page, which could otherwise lay its own content
    // over the Revoke buttons.
    assert.equal(response.headers['content-security-policy'], "frame-ancestors 'none'");
    assert.ok(!response.body.includes(hostileName));
    // The key used on /v1/messages has a last used time; the one issued since has never been
    // used. The rows are in the order the keys were issued, newest first. Each time is shown
    // as a UTC date, with the date and time in the tooltip.
    const timestamp =
      '<time datetime="[^"]+" title="[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:]{8} UTC">[0-9]{4}-[0-9]{2}-[0-9]{2}</time>';
    assert.match(
      response.body,
      new RegExp(
        `<th scope="row">&lt;script&gt;alert\\(1\\)&lt;/script&gt;</th>\\s*<td>${timestamp}</td>\\s*<td>never</td>`
      )
    );
    assert.match(
      response.body,
      new RegExp(`<th scope="row">acme</th>\\s*<td>${timestamp}</td>\\s*<td>${timestamp}</td>`)
    );
    // Neither key is on the page a second time.
    assert.ok(!response.body.includes(acmeKey));
    assert.ok(!response.body.includes(hostileKey));
  });

  it('revokes a key over the admin route, after which it gets 401', async () => {
    const page = await router.request('GET', '/admin', { headers: ADMIN_PASSWORD });
    // The newest key is listed first, so the first Revoke button of the page is its row's.
    const newestRevokeButton = /action="\/admin\/keys\/([^"/]+)\/revoke"/.exec(page.body);
    assert.notEqual(newestRevokeButton, null, 'The page shows no Revoke button.');
    const newestId = (newestRevokeButton as RegExpExecArray)[1];

    const revoked = await submitAdminForm(router, `/admin/keys/${newestId}/revoke`, {});

    assert.equal(revoked.status, 303);
    assert.equal(revoked.headers.location, '/admin');

    const response = await router.post('/v1/messages', messageRequest(), {
      'x-api-key': hostileKey,
    });

    assert.equal(response.status, 401);
    // The key of the row below, which was not revoked, still works.
    router.queueResponse(upstreamJsonResponse());
    const stillIssued = await router.post('/v1/messages', messageRequest(), {
      'x-api-key': acmeKey,
    });
    assert.equal(stillIssued.status, 200);
  });

  it('answers 500 and leaves the keys as they were when the key file cannot be written', async () => {
    // The store is written to a temporary file and renamed over the key file. A directory of the
    // key file's name cannot be replaced by a file, which fails the write without depending on
    // file system permissions.
    const keyFile = '.router-keys.json';
    const acmeRecord = (JSON.parse(readKeyFile()) as { clientName: string; id: string }[]).find(
      (record) => record.clientName === 'acme'
    ) as { id: string };
    rmSync(keyFile);
    mkdirSync(keyFile);

    const issued = await submitAdminForm(router, '/admin/keys', { 'client-name': 'half-made' });
    const revoked = await submitAdminForm(router, `/admin/keys/${acmeRecord.id}/revoke`, {});

    assert.equal(issued.status, 500);
    assert.equal(revoked.status, 500);

    rmSync(keyFile, { recursive: true });
    // The key whose revocation failed is still issued, and the key whose issuing failed is not.
    router.queueResponse(upstreamJsonResponse());
    const stillIssued = await router.post('/v1/messages', messageRequest(), {
      'x-api-key': acmeKey,
    });
    assert.equal(stillIssued.status, 200);
    const page = await router.request('GET', '/admin', { headers: ADMIN_PASSWORD });
    assert.ok(!page.body.includes('half-made'));
    assert.match(page.body, /<th scope="row">acme<\/th>/);
  });
});
