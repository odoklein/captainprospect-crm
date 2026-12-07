// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { getRuntimeConfig } from "@/lib/runtime-config/client";
import { whenIdle } from "@/lib/when-idle";

Sentry.init({
  dsn: "https://e9e7ab45ba6bbfc9c14ca4097f11ceab@o4510960325885952.ingest.de.sentry.io/4510960330342480",

  // One page view in ten is traced: enough for the trends, without a trace for every request.
  tracesSampleRate: 0.1,
  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Define how likely Replay events are sampled.
  // This sets the sample rate to be 10%. You may want this to be 100% while
  // in development and sample at a lower rate in production
  replaysSessionSampleRate: 0.1,

  // Define how likely Replay events are sampled when an error occurs.
  replaysOnErrorSampleRate: 1.0,

  // Enable sending user PII (Personally Identifiable Information)
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: true,
});

// One session recorder at a time: OpenReplay when the instance has it, else Sentry Replay
// (separate download, after the first screen).
const { enabled, projectKey } = getRuntimeConfig().openreplay;
if (!enabled || !projectKey) {
  whenIdle(() => {
    import("@/lib/sentry-replay")
      .then(({ replayIntegration }) => Sentry.addIntegration(replayIntegration()))
      .catch(() => undefined);
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
