
import "server-only";

import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { clearRateLimit, consumeRateLimit } from "@/lib/rate-limit";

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
        if (
          !credentials?.email ||
          !credentials.password ||
          credentials.password.length > 1024
        ) {
          return null;
        }

        const email = credentials.email.trim().toLowerCase();
        if (
          email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
          return null;
        }

        const rateLimit = await consumeRateLimit(
          "login",
          email,
          10,
          15 * 60 * 1000,
        );
        if (!rateLimit.allowed) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email },
        });

        if (!user || !user.active || !user.emailVerified) {
          return null;
        }

        const passwordIsValid = await bcrypt.compare(
          credentials.password,
          user.passwordHash,
        );

        if (!passwordIsValid) {
          return null;
        }

        await clearRateLimit("login", email);

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          storeId: user.storeId,
          authVersion: user.authVersion,
        };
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
