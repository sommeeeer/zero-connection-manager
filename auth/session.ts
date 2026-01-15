import { sealData, unsealData } from "iron-session";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";

import { decodeJwt } from "jose";
import { subjects } from "auth/subjects";
import { client } from "./helpers";
import type { UserType } from "@/lib/types";

export interface SessionData {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  user: {
    id: string;
    type: UserType;
    companyId: string[];
  };
}
const sessionPassword = process.env.SESSION_PASSWORD;
if (!sessionPassword || sessionPassword.length < 32) {
  throw new Error("SESSION_PASSWORD environment variable must be set and be at least 32 characters long.");
}

const sessionOptions = {
  password: sessionPassword,
  cookieName: "session_cookie",
  cookieOptions: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    path: "/",
    sameSite: "lax" as const,
    expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
  },
};

export async function saveSession(session: SessionData) {
  const encryptedSession = await sealData(session, { password: sessionOptions.password });
  setCookie(sessionOptions.cookieName, encryptedSession, sessionOptions.cookieOptions);
}

export async function getSession(): Promise<SessionData | null> {
  const encryptedSession = getCookie(sessionOptions.cookieName);
  if (!encryptedSession) {
    return null;
  }
  const session = await unsealData<SessionData>(encryptedSession, { password: sessionOptions.password });

  // FAST PATH: If the token has an expiration and it's in the future, return immediately.
  if (session.accessTokenExpiresAt && session.accessTokenExpiresAt * 1000 > Date.now() + 30000) {
    console.log("Access token is still valid based on cached expiration time.");
    return session;
  }

  console.log("Access token is invalid or expired. Attempting to refresh...");

  // If the token is invalid (likely expired), try to refresh it.
  try {
    const verified = await client.verify(subjects, session.accessToken, {
      refresh: session.refreshToken,
    });

    if (verified.err || !verified.tokens) {
      console.error("Token verification failed:", verified.err);
      await clearSession();
      return null;
    }

    const newPayload = decodeJwt(verified.tokens.access);
    const newSession: SessionData = {
      accessToken: verified.tokens.access,
      refreshToken: verified.tokens.refresh,
      accessTokenExpiresAt: newPayload.exp ?? 0,
      user: {
        id: verified.subject.properties.id,
        type: verified.subject.properties.type,
        companyId: verified.subject.properties.companyId ?? [],
      },
    };

    await saveSession(newSession);
    return newSession;
  } catch (error) {
    console.error("Session refresh failed:", error);
    await clearSession();
    return null;
  }
}

export async function clearSession() {
  deleteCookie(sessionOptions.cookieName, {
    path: sessionOptions.cookieOptions.path,
  });
}
