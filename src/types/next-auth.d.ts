
import type { DefaultSession } from "next-auth";
import type { UserRole } from "@/generated/prisma/client";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
      storeId: string;
      authVersion: number;
    } & DefaultSession["user"];
  }

  interface User {
    role: UserRole;
    storeId: string;
    authVersion: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: UserRole;
    storeId: string;
    authVersion: number;
    invalidated: boolean;
  }
}
