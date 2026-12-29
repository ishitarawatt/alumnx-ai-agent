import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { config } from "./config";
import { query } from "./db";

/**
 * No sign-up wall: each browser gets a random id in a signed, http-only cookie. That is enough
 * to bring people back to their chats, and there is no email or password to leak.
 */
const USER_COOKIE = "uid";
const ADMIN_COOKIE = "dash";
const YEAR = 60 * 60 * 24 * 365;

const sign = (value: string) => createHmac("sha256", config.sessionSecret).update(value).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const x = createHmac("sha256", "compare").update(a).digest();
  const y = createHmac("sha256", "compare").update(b).digest();
  return timingSafeEqual(x, y);
}

export const seal = (value: string) => `${value}.${sign(value)}`;

export function unseal(token: string | undefined): string | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const value = token.slice(0, dot);
  return safeEqual(token.slice(dot + 1), sign(value)) ? value : null;
}

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP_COOKIES,
  path: "/",
  maxAge,
});

export async function currentUser(): Promise<string | null> {
  return unseal((await cookies()).get(USER_COOKIE)?.value);
}

export async function requireUser(): Promise<string> {
  const jar = await cookies();
  const id = unseal(jar.get(USER_COOKIE)?.value) ?? randomUUID();
  jar.set(USER_COOKIE, seal(id), cookieOptions(YEAR));
  await query("INSERT INTO users (id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  return id;
}

export async function forgetUserCookie() {
  (await cookies()).delete(USER_COOKIE);
}

export async function isAdmin(): Promise<boolean> {
  const value = unseal((await cookies()).get(ADMIN_COOKIE)?.value);
  if (!value?.startsWith("admin:")) return false;
  return Number(value.slice(6)) > Date.now();
}

export async function startAdminSession() {
  const hours = 12;
  const expires = Date.now() + hours * 3_600_000;
  (await cookies()).set(ADMIN_COOKIE, seal(`admin:${expires}`), cookieOptions(hours * 3600));
}
