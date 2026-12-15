// ============================================
// RDV JOBS IN THE APP PROCESS — validation, reminders, feedback requests.
//
// The Console scheduler calls /api/instance/cron only for the instances it
// manages; app.captainprospect.fr is not one of them, so these RDV jobs never
// ran there. The app now runs them itself, started from instrumentation.ts.
// Each job is safe to run twice (claims, once-per-RDV markers), so an instance
// that the Console also schedules only gets the odd extra no-op run.
//
// MEETING_JOBS_IN_PROCESS=off turns it off (for example on a second replica).
// ============================================

import { CRON_JOBS, cronRequestFor, type CronJob } from "@/lib/instance/cron-jobs";

const JOBS: { id: string; due: (d: Date) => boolean }[] = [
    { id: "meeting-auto-validate", due: (d) => d.getUTCMinutes() % 10 === 0 },
    { id: "meeting-reminders", due: (d) => d.getUTCMinutes() === 0 },
    { id: "meeting-feedback-requests", due: (d) => d.getUTCMinutes() === 15 },
];

const g = globalThis as typeof globalThis & { __meetingJobsTimer?: ReturnType<typeof setInterval> };

export function startMeetingJobs(): void {
    if (process.env.MEETING_JOBS_IN_PROCESS === "off" || g.__meetingJobsTimer) return;
    const port = process.env.PORT || "5000";
    const base = `http://127.0.0.1:${port}`;
    const running = new Set<string>();
    const lastMinute = new Map<string, string>();

    const tick = () => {
        const now = new Date();
        const minute = now.toISOString().slice(0, 16);
        for (const j of JOBS) {
            if (!j.due(now) || running.has(j.id) || lastMinute.get(j.id) === minute) continue;
            lastMinute.set(j.id, minute);
            const job: CronJob | undefined = CRON_JOBS.find((c) => c.id === j.id);
            if (!job) continue;
            running.add(j.id);
            job.run(cronRequestFor(job, base, process.env.CRON_SECRET))
                .then(async (res) => {
                    if (!res.ok) console.error(`[meeting-jobs] ${j.id} answered ${res.status}`);
                })
                .catch((err) => console.error(`[meeting-jobs] ${j.id} failed`, err))
                .finally(() => running.delete(j.id));
        }
    };

    // Several ticks a minute, so timer drift never skips a scheduled minute.
    const timer = setInterval(tick, 20_000);
    timer.unref?.();
    g.__meetingJobsTimer = timer;
}
