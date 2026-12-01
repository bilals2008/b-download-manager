/**
 * How many downloads the queue runs at once, as the choices both the queue
 * panel and the Scheduler window offer.
 *
 * The engine clamps the same range (`1..8`), so the two windows cannot offer a
 * number the engine would refuse.
 */
export const QUEUE_LIMIT_OPTIONS = Array.from({ length: 8 }, (_, index) => ({
  value: String(index + 1),
  label: String(index + 1),
}));
