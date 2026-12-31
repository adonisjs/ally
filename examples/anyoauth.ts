/*
 * @adonisjs/ally
 *
 * (c) AdonisJS
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import router from '@adonisjs/core/services/router'

router.get('anyoauth', async ({ response }) => {
  return response.send('<a href="/anyoauth/redirect"> Login with AnyOAuth </a>')
})

router.get('/anyoauth/redirect', async ({ ally }) => {
  return ally.use('anyoauth').redirect()
})

router.get('/anyoauth/callback', async ({ ally }) => {
  const anyoauth = ally.use('anyoauth')

  if (anyoauth.accessDenied()) {
    return 'Access was denied'
  }

  if (anyoauth.stateMisMatch()) {
    return 'Request expired. Retry again'
  }

  if (anyoauth.hasError()) {
    return anyoauth.getError()
  }

  return anyoauth.user()
})
