import { ZeroProvider } from "@rocicorp/zero/react";
import { useMemo } from "react";
import { useRouter } from "@tanstack/react-router";
import { createMutators } from "@database/mutators";
import { schema } from "@database/zero-schema";
import type { Mutators } from "@database/mutators";
import type { Schema } from "@database/zero-schema";
import type { Zero } from "@rocicorp/zero";
import { useSession } from "@/auth/provider";
import { ConnectionManager } from "./connection-manager";

export function ZeroInit({ children }: { children: React.ReactNode }) {
  const { session } = useSession();
  const router = useRouter();

  const server = import.meta.env.VITE_ZERO_URL as string;
  const disconnectTimeoutMin = Number(import.meta.env.VITE_ZERO_DISCONNECT_TIMEOUT_MIN ?? "4");
  const disconnectTimeoutMs = Number.isFinite(disconnectTimeoutMin)
    ? Math.max(1, Math.trunc(disconnectTimeoutMin)) * 60_000
    : 4 * 60_000;

  const authToken = session?.accessToken ?? undefined;

  const opts = useMemo(() => {
    const userID = session?.user?.id ?? "anon";

    return {
      schema,
      server,
      userID,
      auth: authToken,
      disconnectTimeoutMs,
      mutators: createMutators(session?.user ?? undefined),
      init: (zero: Zero<Schema, Mutators>) => {
        router.update({
          context: {
            ...router.options.context,
            zero,
            session,
          },
        });
        router.invalidate();
      },
    };
  }, [authToken, disconnectTimeoutMs, router, server, session]);

  return (
    <ZeroProvider key={authToken ?? "anon"} {...opts}>
      <ConnectionManager />
      {children}
    </ZeroProvider>
  );
}
