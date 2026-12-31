/*
 * @adonisjs/ally
 *
 * (c) AdonisJS
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http'

import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import { HttpContextFactory } from '@adonisjs/core/factories/http'

import { AnyOAuthDriver } from '../src/drivers/anyoauth.ts'
import { E_ANYOAUTH_INVALID_PROFILE, E_ANYOAUTH_INVALID_PROVIDER } from '../src/errors.ts'

type RecordedRequest = {
  method?: string
  url?: string
  headers: IncomingHttpHeaders
  body: string
}

function createCallbackContext(
  qs: Record<string, string>,
  cookies: Record<string, string> = {}
): HttpContext {
  const ctx = new HttpContextFactory().create()
  ctx.request.updateQs(qs)
  ctx.request.encryptedCookie = (key: string) => cookies[key]
  return ctx
}

function createDriver(
  ctx: HttpContext,
  overrides: Partial<ConstructorParameters<typeof AnyOAuthDriver>[1]> = {}
) {
  return new AnyOAuthDriver(ctx, {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    callbackUrl: 'http://localhost/anyoauth/callback',
    ...overrides,
  })
}

async function startMockServer(
  handler: (request: RecordedRequest, response: ServerResponse) => void
) {
  const requests: RecordedRequest[] = []
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }

    const recorded: RecordedRequest = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      body: Buffer.concat(chunks).toString('utf8'),
    }
    requests.push(recorded)
    handler(recorded, response)
  })

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  }
}

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

test.group('AnyOAuth driver', () => {
  test('build authorization redirect URL with PKCE, state and default provider', async ({
    assert,
  }) => {
    const ctx = new HttpContextFactory().create()
    const cookies: Record<string, string> = {}
    let redirectTo = ''

    ;(ctx.response as any).encryptedCookie = (name: string, value: string) => {
      cookies[name] = value
    }
    ;(ctx.response as any).redirect = (url: string) => {
      redirectTo = url
    }

    const driver = createDriver(ctx)
    await driver.redirect()

    const url = new URL(redirectTo)
    assert.equal(url.origin + url.pathname, 'https://api.anyoauth.com/authorize')
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('client_id'), 'client-id')
    assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost/anyoauth/callback')
    assert.equal(url.searchParams.get('provider'), 'google')
    assert.equal(url.searchParams.get('scope'), 'profile')

    const challenge = url.searchParams.get('code_challenge')!
    assert.match(challenge, /^[A-Za-z0-9_-]{43}$/)
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')

    const verifier = cookies.anyoauth_oauth_code_verifier
    assert.isString(verifier)
    assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'))

    const state = url.searchParams.get('state')!
    assert.isAtLeast(state.length, 16)
    assert.equal(cookies.anyoauth_oauth_state, state)
  })

  test('use configured provider and scopes', async ({ assert }) => {
    const ctx = new HttpContextFactory().create()
    ;(ctx.response as any).encryptedCookie = () => {}

    const driver = createDriver(ctx, { provider: 'github', scopes: ['profile', 'email'] })
    const url = new URL(await driver.redirectUrl())

    assert.equal(url.searchParams.get('provider'), 'github')
    assert.equal(url.searchParams.get('scope'), 'profile email')
    assert.equal(url.searchParams.get('response_type'), 'code')
  })

  test('reject unsupported provider', async ({ assert }) => {
    const ctx = new HttpContextFactory().create()
    ;(ctx.response as any).encryptedCookie = () => {}

    const driver = createDriver(ctx, { provider: 'gitlab' as any })
    await assert.rejects(async () => driver.redirectUrl(), E_ANYOAUTH_INVALID_PROVIDER)
  })

  test('exchange authorization code and map profile to ally user', async ({ assert }) => {
    const profile = {
      subject: 'usr_anyoauth_1',
      provider: 'google',
      providerSubject: 'google-sub-1',
      name: 'Ada Lovelace',
      username: 'ada',
      email: 'ada@example.com',
      emailVerified: true,
      avatarUrl: 'https://example.com/ada.png',
    }

    const server = await startMockServer((request, response) => {
      if (request.method === 'POST' && request.url === '/v1/token') {
        return json(response, 200, {
          access_token: 'aop_test_token',
          token_type: 'Bearer',
          expires_in: 900,
          scope: 'profile',
        })
      }

      if (request.method === 'GET' && request.url === '/v1/profile') {
        return json(response, 200, profile)
      }

      return json(response, 404, { error: 'not_found' })
    })

    try {
      const ctx = createCallbackContext(
        { code: 'auth-code', state: 'state-value' },
        {
          anyoauth_oauth_state: 'state-value',
          anyoauth_oauth_code_verifier: 'verifier-value',
        }
      )
      const driver = createDriver(ctx, {
        accessTokenUrl: `${server.url}/v1/token`,
        userInfoUrl: `${server.url}/v1/profile`,
      })

      const user = await driver.user()

      assert.equal(server.requests.length, 2)

      const tokenRequest = server.requests[0]
      assert.include(tokenRequest.headers['content-type']!, 'application/x-www-form-urlencoded')
      const tokenBody = new URLSearchParams(tokenRequest.body)
      assert.equal(tokenBody.get('grant_type'), 'authorization_code')
      assert.equal(tokenBody.get('code'), 'auth-code')
      assert.equal(tokenBody.get('client_id'), 'client-id')
      assert.equal(tokenBody.get('client_secret'), 'client-secret')
      assert.equal(tokenBody.get('redirect_uri'), 'http://localhost/anyoauth/callback')
      assert.equal(tokenBody.get('code_verifier'), 'verifier-value')

      const profileRequest = server.requests[1]
      assert.equal(profileRequest.headers.authorization, 'Bearer aop_test_token')
      assert.equal(profileRequest.headers.accept, 'application/json')

      assert.equal(user.id, profile.subject)
      assert.equal(user.nickName, profile.username)
      assert.equal(user.name, profile.name)
      assert.equal(user.email, profile.email)
      assert.equal(user.emailVerificationState, 'verified')
      assert.equal(user.avatarUrl, profile.avatarUrl)
      assert.deepEqual(user.original, profile)
      assert.equal(user.token.token, 'aop_test_token')
      assert.equal(user.token.type, 'Bearer')
      assert.equal(user.token.expiresIn, 900)
      assert.equal(user.token.scope, 'profile')
    } finally {
      await server.close()
    }
  })

  test('fetch profile with an existing token and apply fallbacks', async ({ assert }) => {
    const profile = {
      subject: 'usr_anyoauth_2',
      provider: 'github',
      providerSubject: 'github-sub-2',
      name: null,
      username: null,
      email: 'octocat@example.com',
      emailVerified: false,
      avatarUrl: null,
    }

    const server = await startMockServer((request, response) => {
      if (request.method === 'GET' && request.url === '/v1/profile') {
        return json(response, 200, profile)
      }
      return json(response, 404, { error: 'not_found' })
    })

    try {
      const ctx = createCallbackContext({})
      const driver = createDriver(ctx, { userInfoUrl: `${server.url}/v1/profile` })

      const user = await driver.userFromToken('aop_existing_token')

      assert.equal(server.requests[0].headers.authorization, 'Bearer aop_existing_token')
      assert.equal(server.requests[0].headers.accept, 'application/json')
      assert.equal(user.id, profile.subject)
      assert.equal(user.nickName, '')
      assert.equal(user.name, profile.email)
      assert.equal(user.email, profile.email)
      assert.equal(user.emailVerificationState, 'unverified')
      assert.isNull(user.avatarUrl)
      assert.deepEqual(user.token, { token: 'aop_existing_token', type: 'bearer' })
    } finally {
      await server.close()
    }
  })

  test('reject profile without a non-empty subject', async ({ assert }) => {
    for (const body of [{ email: 'missing@example.com' }, { subject: '' }, { subject: '   ' }]) {
      const server = await startMockServer((_request, response) => {
        return json(response, 200, body)
      })

      try {
        const ctx = createCallbackContext({})
        const driver = createDriver(ctx, { userInfoUrl: `${server.url}/v1/profile` })

        await assert.rejects(
          () => driver.userFromToken('aop_existing_token'),
          E_ANYOAUTH_INVALID_PROFILE
        )
      } finally {
        await server.close()
      }
    }
  })

  test('report access denied and provider errors', ({ assert }) => {
    const denied = createDriver(
      createCallbackContext(
        { error: 'access_denied', state: 'state' },
        { anyoauth_oauth_state: 'state' }
      )
    )
    assert.isTrue(denied.hasError())
    assert.equal(denied.getError(), 'access_denied')
    assert.isTrue(denied.accessDenied())

    const missingCode = createDriver(createCallbackContext({}))
    assert.isTrue(missingCode.hasError())
    assert.equal(missingCode.getError(), 'unknown_error')
    assert.isFalse(missingCode.accessDenied())

    const valid = createDriver(
      createCallbackContext({ code: 'code', state: 'state' }, { anyoauth_oauth_state: 'state' })
    )
    assert.isFalse(valid.hasError())
    assert.isNull(valid.getError())
    assert.isFalse(valid.accessDenied())
  })

  test('report state mismatch when the PKCE verifier cookie is missing', ({ assert }) => {
    const driver = createDriver(
      createCallbackContext({ code: 'code', state: 'state' }, { anyoauth_oauth_state: 'state' })
    )

    assert.isTrue(driver.stateMisMatch())
  })
})
