/** Marks a box that sets no padding of its own, so an error straight inside it gets a margin (styles.css). */
export const unpadded = (className = ""): "" | undefined => (/(^|\s)p[xytbse]?-/.test(className) ? undefined : "");
