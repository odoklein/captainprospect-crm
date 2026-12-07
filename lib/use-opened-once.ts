import { useState } from "react";

/**
 * True from the first time `open` is true: for a panel downloaded when it is first opened,
 * then kept mounted (closing animation, what was typed in it).
 */
export function useOpenedOnce(open: boolean): boolean {
    const [opened, setOpened] = useState(open);
    if (open && !opened) setOpened(true);
    return opened || open;
}
