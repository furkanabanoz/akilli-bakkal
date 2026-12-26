
import "server-only";

import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { authenticateCredentials } from "@/lib/auth-credentials";
import { prisma } from "@/lib/prisma";

export const authOptions: NextAuthOptions = {
  secret: process.env.AUTH_SECRET,
  logger: {
    error(code) {
      // Invalid or expired client cookies are expected authentication failures.
      if (code !== "JWT_SESSION_ERROR") console.error("Authentication error", { code });
    },
  },

  session: {
    strategy: "jwt",
  },

  pages: {
    signIn: "/login",
  },

  providers: [
    CredentialsProvider({
      name: "E-posta ve parola",

      credentials: {
        email: {
          label: "E-posta",
          type: "email",
        },
        password: {
          label: "Parola",
          type: "password",
        },
      },

      async authorize(credentials) {
        return authenticateCredentials(credentials);
      },
    }),
  ],

  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.storeId = user.storeId;
        token.authVersion = user.authVersion;
        token.invalidated = false;
      } else if (token.id && !token.invalidated) {
        const currentUser = await prisma.user.findUnique({
          where: { id: token.id },
          select: {
            active: true,
            emailVerified: true,
            role: true,
            storeId: true,
            authVersion: true,
          },
        });

        if (
          !currentUser ||
          !currentUser.active ||
          !currentUser.emailVerified ||
          currentUser.storeId !== token.storeId ||
          currentUser.authVersion !== token.authVersion
        ) {
          token.invalidated = true;
          token.id = "";
          token.storeId = "";
        } else {
          token.role = currentUser.role;
          token.storeId = currentUser.storeId;
          token.authVersion = currentUser.authVersion;
        }
      }

      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.invalidated ? "" : token.id;
        session.user.role = token.role;
        session.user.storeId = token.invalidated ? "" : token.storeId;
        session.user.authVersion = token.authVersion;
      }

      return session;
    },
  },
};
