import type { UserRole, UserStatus } from "../shared/types";

export interface Env {
  PORTAL_KV: KVNamespace;
  ASSETS?: Fetcher;
  AI?: Ai;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_BRANCH: string;
  RELEASE_TAG?: string;
  // Secrets (must ONLY be configured via wrangler secret put / Cloudflare Dashboard)
  GITHUB_TOKEN: string;
  ADMIN_PASSWORD: string;
  SESSION_SECRET: string;
  INVITE_CODE?: string;
  DISCORD_WEBHOOK_URL?: string;
  ADMIN_DISCORD_WEBHOOK_URL?: string;
  PUBLIC_DISCORD_WEBHOOK_URL?: string;
}

export interface StoredUserRecord {
  id: string;
  displayName: string;
  normalizedName: string;
  passwordHash: string;
  passwordSalt: string;
  passwordIterations: number;
  role: "member" | "admin";
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
  avatarColor: string;
  avatarDataUrl?: string;
  mustChangePassword?: boolean;
}

export interface AdminProfileRecord {
  displayName: string;
  avatarColor: string;
  avatarDataUrl?: string;
  devMode?: boolean;
  updatedAt: string;
}

export interface ItemDescriptionOverride {
  zh?: string;
  en?: string;
  source?: "manual" | "ai";
  updatedAt?: string;
}

export interface SessionPayload {
  sub: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  iat: number;
  exp: number;
}
