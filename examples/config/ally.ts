import { defineConfig, services } from '../../index.ts'

const allyConfig = defineConfig({
  anyoauth: services.anyoauth({
    clientId: process.env.ANYOAUTH_CLIENT_ID!,
    clientSecret: process.env.ANYOAUTH_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/anyoauth/callback`,
    provider: 'google',
  }),
  discord: services.discord({
    clientId: process.env.DISCORD_CLIENT_ID!,
    clientSecret: process.env.DISCORD_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/discord/callback`,
  }),
  google: services.google({
    clientId: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/google/callback`,
  }),
  github: services.github({
    clientId: process.env.GITHUB_CLIENT_ID!,
    clientSecret: process.env.GITHUB_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/github/callback`,
  }),
  linkedin: services.linkedin({
    clientId: process.env.LINKEDIN_CLIENT_ID!,
    clientSecret: process.env.LINKEDIN_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/linkedin/callback`,
  }),
  linkedinOpenidConnect: services.linkedinOpenidConnect({
    clientId: process.env.LINKEDIN_CLIENT_ID!,
    clientSecret: process.env.LINKEDIN_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/linkedin/callback`,
  }),
  twitter: services.twitter({
    clientId: process.env.TWITTER_API_KEY!,
    clientSecret: process.env.TWITTER_APP_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/twitter/callback`,
  }),
  twitterX: services.twitterX({
    clientId: process.env.TWITTER_X_CLIENT_ID!,
    clientSecret: process.env.TWITTER_X_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/twitter-x/callback`,
  }),
  facebook: services.facebook({
    clientId: process.env.FACEBOOK_CLIENT_ID!,
    clientSecret: process.env.FACEBOOK_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/facebook/callback`,
  }),
  spotify: services.spotify({
    clientId: process.env.SPOTIFY_CLIENT_ID!,
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET!,
    callbackUrl: `http://localhost:${process.env.PORT}/spotify/callback`,
  }),
})

declare module '@adonisjs/ally/types' {
  interface SocialProviders extends InferSocialProviders<typeof allyConfig> {}
}
export default allyConfig
