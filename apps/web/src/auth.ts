import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const customIssuer = process.env.AUTH_GOOGLE_ISSUER?.trim();

const googleProvider =
  customIssuer && customIssuer.length > 0
    ? Google({
        clientId: process.env.AUTH_GOOGLE_ID ?? "",
        clientSecret: process.env.AUTH_GOOGLE_SECRET ?? "",
        issuer: customIssuer,
        authorization: {
          url: `${customIssuer}/authorize`,
          params: { scope: "openid email profile" },
        },
        token: `${customIssuer}/token`,
        userinfo: `${customIssuer}/userinfo`,
        jwks_endpoint: `${customIssuer}/jwks`,
      })
    : Google({
        clientId: process.env.AUTH_GOOGLE_ID ?? "",
        clientSecret: process.env.AUTH_GOOGLE_SECRET ?? "",
      });

const nextAuth = NextAuth({
  secret: process.env.AUTH_SECRET ?? "dev_only_replace_with_32_plus_char_auth_secret_key",
  trustHost: true,
  providers: [googleProvider],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async jwt({ token, account, profile }) {
      if (account?.providerAccountId) {
        token.googleSub = account.providerAccountId;
      }
      if (profile?.email) {
        token.email = profile.email;
      }
      if (profile?.name) {
        token.name = profile.name;
      }
      return token;
    },
    async session({ session, token }) {
      const enriched = session as typeof session & {
        googleSub?: string;
      };
      if (typeof token.googleSub === "string") {
        enriched.googleSub = token.googleSub;
      } else if (typeof token.sub === "string") {
        enriched.googleSub = token.sub;
      }
      return enriched;
    },
  },
});

export const handlers: typeof nextAuth.handlers = nextAuth.handlers;
export const auth: typeof nextAuth.auth = nextAuth.auth;
export const signIn: typeof nextAuth.signIn = nextAuth.signIn;
export const signOut: typeof nextAuth.signOut = nextAuth.signOut;
