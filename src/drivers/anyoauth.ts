/*
 * @adonisjs/ally
 *
 * (c) AdonisJS
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import type { HttpContext } from '@adonisjs/core/http'
import type { HttpClient } from '@poppinss/oauth-client'

import type {
  AnyOAuthToken,
  AnyOAuthScopes,
  AllyUserContract,
  AnyOAuthDriverConfig,
  ApiRequestContract,
  RedirectRequestContract,
  Oauth2AccessToken,
} from '../types.ts'
import { Oauth2Driver } from '../abstract_drivers/oauth2.ts'
import * as errors from '../errors.ts'

const SUPPORTED_PROVIDERS = ['google', 'github', 'email'] as const

/**
 * AnyOAuth OAuth2 driver for authenticating users through an AnyOAuth
 * project. Supports Google, GitHub and passwordless email upstream
 * providers using the OAuth 2.0 authorization code flow with PKCE.
 *
 * @example
 * ```ts
 * router.get('/anyoauth/redirect', ({ ally }) => {
 *   return ally.use('anyoauth').redirect()
 * })
 *
 * router.get('/anyoauth/callback', async ({ ally }) => {
 *   const anyoauth = ally.use('anyoauth')
 *
 *   if (anyoauth.accessDenied()) {
 *     return 'Access was denied'
 *   }
 *
 *   if (anyoauth.stateMisMatch()) {
 *     return 'State mismatch error'
 *   }
 *
 *   if (anyoauth.hasError()) {
 *     return anyoauth.getError()
 *   }
 *
 *   const user = await anyoauth.user()
 *   return user
 * })
 * ```
 */
export class AnyOAuthDriver extends Oauth2Driver<AnyOAuthToken, AnyOAuthScopes> {
  /**
   * AnyOAuth token endpoint URL.
   */
  protected accessTokenUrl = 'https://api.anyoauth.com/v1/token'
  /**
   * AnyOAuth authorization endpoint URL.
   */
  protected authorizeUrl = 'https://api.anyoauth.com/authorize'
  /**
   * AnyOAuth profile endpoint URL.
   */
  protected userInfoUrl = 'https://api.anyoauth.com/v1/profile'

  /**
   * The param name for the authorization code
   */
  protected codeParamName = 'code'

  /**
   * The param name for the error
   */
  protected errorParamName = 'error'

  /**
   * Cookie name for storing the "anyoauth_oauth_state"
   */
  protected stateCookieName = 'anyoauth_oauth_state'

  /**
   * Cookie name for storing the PKCE code verifier
   */
  protected codeVerifierCookieName = 'anyoauth_oauth_code_verifier'

  /**
   * Parameter name to be used for sending and receiving the state
   * from AnyOAuth
   */
  protected stateParamName = 'state'

  /**
   * Parameter name for defining the scopes
   */
  protected scopeParamName = 'scope'

  /**
   * Scopes separator
   */
  protected scopesSeparator = ' '

  /**
   * @param ctx - The HTTP context
   * @param config - Configuration for the AnyOAuth driver
   */
  constructor(
    ctx: HttpContext,
    public config: AnyOAuthDriverConfig
  ) {
    super(ctx, config)
    /**
     * Extremely important to call the following method to clear the
     * state set by the redirect request
     */
    this.loadState()
  }

  /**
   * Configures the redirect request with default scopes, response type
   * and the upstream provider.
   *
   * @param request - The redirect request to configure
   */
  protected configureRedirectRequest(request: RedirectRequestContract<AnyOAuthScopes>) {
    /**
     * AnyOAuth requires PKCE S256. The verifier and the challenge are
     * added by the base OAuth2 driver because "codeVerifierCookieName"
     * is defined on this driver.
     */
    const provider = this.config.provider ?? 'google'
    if (!(SUPPORTED_PROVIDERS as readonly string[]).includes(provider)) {
      throw new errors.E_ANYOAUTH_INVALID_PROVIDER([String(provider)])
    }

    /**
     * Define user defined scopes or the default one
     */
    request.scopes(this.config.scopes || ['profile'])

    /**
     * Set "response_type" and "provider" params
     */
    request.param('response_type', 'code')
    request.param('provider', provider)
  }

  /**
   * Creates an authenticated HTTP request with the proper authorization
   * header for AnyOAuth API calls.
   *
   * @param url - The API endpoint URL
   * @param token - The access token
   */
  protected getAuthenticatedRequest(url: string, token: string): HttpClient {
    const request = this.httpClient(url)
    request.header('Authorization', `Bearer ${token}`)
    request.header('Accept', 'application/json')
    request.parseAs('json')
    return request
  }

  /**
   * Fetches the authenticated user's profile from the AnyOAuth API.
   *
   * @param token - The access token
   * @param callback - Optional callback to customize the API request
   */
  protected async getUserInfo(token: string, callback?: (request: ApiRequestContract) => void) {
    const request = this.getAuthenticatedRequest(this.config.userInfoUrl || this.userInfoUrl, token)
    if (typeof callback === 'function') {
      callback(request)
    }

    const body = await request.get()
    if (
      !body ||
      typeof body !== 'object' ||
      typeof body.subject !== 'string' ||
      body.subject.trim().length === 0
    ) {
      throw new errors.E_ANYOAUTH_INVALID_PROFILE(['subject'])
    }

    return {
      id: body.subject,
      nickName: body.username ?? '',
      name: body.name ?? body.username ?? body.email ?? '',
      email: body.email ?? null,
      emailVerificationState: body.emailVerified ? 'verified' : 'unverified',
      avatarUrl: body.avatarUrl ?? null,
      original: body,
    } satisfies Omit<AllyUserContract<Oauth2AccessToken>, 'token'>
  }

  /**
   * Check if the error from the callback indicates that the user
   * denied authorization.
   */
  accessDenied(): boolean {
    const error = this.getError()
    if (!error) {
      return false
    }

    return error === 'access_denied'
  }

  /**
   * Get the authenticated user's profile using the authorization code
   * from the callback request.
   *
   * @param callback - Optional callback to customize the API request
   *
   * @example
   * ```ts
   * const user = await ally.use('anyoauth').user()
   * console.log(user.name, user.email)
   * ```
   */
  async user(callback?: (request: ApiRequestContract) => void) {
    const token = await this.accessToken(callback)
    const user = await this.getUserInfo(token.token, callback)

    return {
      ...user,
      token: token,
    }
  }

  /**
   * Get the user's profile using an existing access token.
   *
   * @param token - The AnyOAuth access token
   * @param callback - Optional callback to customize the API request
   *
   * @example
   * ```ts
   * const user = await ally.use('anyoauth').userFromToken(accessToken)
   * ```
   */
  async userFromToken(token: string, callback?: (request: ApiRequestContract) => void) {
    const user = await this.getUserInfo(token, callback)

    return {
      ...user,
      token: { token, type: 'bearer' as const },
    }
  }
}
