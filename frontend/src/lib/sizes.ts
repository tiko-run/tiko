const MB = 1024 ** 2
const GB = 1024 ** 3

/** Rounded down: what is nearly full must not read as full. The server says sizes in its
 * refusals by the same rule (domain/room.py); `sizes.fixtures.json` holds the two together. */
export function shownSize(bytes: number) {
  const [unit, name] = bytes >= GB ? [GB, 'GB'] : [MB, 'MB']
  const parts = name === 'GB' ? (bytes < 10 * GB ? 100 : 10) : bytes < 10 * MB ? 10 : 1
  return `${Math.floor((bytes * parts) / unit) / parts} ${name}`
}
