/**
 * The one owner of a deliberate process stop.
 *
 * `/restart` and `/shutdown` are the same operation: ask the process to
 * terminate, let the antiCrash plugin flush playback state and disconnect,
 * and leave it to the supervisor (pm2/DJBoot) to decide whether the process
 * comes back. Commands call this helper instead of carrying their own signal
 * and delay, so the two paths cannot drift apart.
 */

/** Supervisors respawn on SIGTERM; antiCrash drains the session before exiting. */
const STOP_SIGNAL: NodeJS.Signals = 'SIGTERM';

/** Give the confirmation reply time to reach Discord before the socket closes. */
const STOP_DELAY_MS = 1000;

/**
 * Schedule the termination signal after the reply has had a chance to send.
 *
 * The timer is deliberately not unref'd: it is the pending work that delivers
 * the stop request, so the event loop must stay alive until it fires.
 */
export function requestProcessStop(): void {
    setTimeout(() => process.kill(process.pid, STOP_SIGNAL), STOP_DELAY_MS);
}
