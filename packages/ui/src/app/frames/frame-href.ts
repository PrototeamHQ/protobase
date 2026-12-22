/**
 * An address a frame's link shows, in the browser's own form, as an anchor reports its `href`, so the frame finds the
 * link it clicks by it. One the browser cannot read, such as a host with a space, links nowhere: `undefined`, as the
 * frame's other refused links.
 */
export const frameHref = (address: string, base: string) => (URL.canParse(address, base) ? new URL(address, base).href : undefined)
