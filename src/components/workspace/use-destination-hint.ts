import { useEffect, type Dispatch, type SetStateAction } from "react";

import { isDesktop } from "@/lib/errors";
import { inspectDestination, type DestinationInfo } from "@/lib/ipc";

/**
 * Announce an existing file before the second click replaces it.
 *
 * The check is a debounce, so the engine is not asked for every letter of the
 * address. A half-typed folder is not an error yet; Download checks again and
 * shows what the engine says.
 */
export function useDestinationHint({
  open,
  target,
  setDestination,
}: {
  open: boolean;
  target: string;
  setDestination: Dispatch<SetStateAction<DestinationInfo | null>>;
}) {
  useEffect(() => {
    setDestination(null);
    if (!open || !isDesktop() || !target) {
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      inspectDestination(target)
        .then((answer) => {
          if (active) {
            setDestination(answer);
          }
        })
        .catch(() => {
          // A half-typed folder is not an error yet; Download checks again
          // and shows what the engine says.
        });
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, target, setDestination]);
}
