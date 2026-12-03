/**
 * The rules of a checksum, without a window or the engine.
 *
 * The engine applies these same rules on its side of the bridge; the window
 * applies them as the reader types, so a wrong length or a stray letter is
 * named beside the field instead of coming back as a failed check.
 */

/** The algorithms the verification window offers. */
export const VERIFY_ALGORITHMS: { value: string; label: string }[] = [
  { value: "auto", label: "From the hash" },
  { value: "sha256", label: "SHA-256" },
  { value: "sha512", label: "SHA-512" },
  { value: "md5", label: "MD5" },
  { value: "sha1", label: "SHA-1" },
  { value: "crc32", label: "CRC32" },
];

/** How many hex digits each algorithm's hash has. */
const DIGITS: Record<string, number> = {
  crc32: 8,
  md5: 32,
  sha1: 40,
  sha256: 64,
  sha512: 128,
};

/** The algorithms, in the order their lengths name them. */
const BY_DIGITS: Record<number, string> = {
  8: "CRC32",
  32: "MD5",
  40: "SHA-1",
  64: "SHA-256",
  128: "SHA-512",
};

/**
 * MD5 and SHA-1 are offered because pages still publish them. They catch a
 * broken transfer, not a file that was tampered with; the window says so once
 * rather than beside every result.
 */
export const WEAK_ALGORITHMS = ["MD5", "SHA-1"];

/** The name the window prints for an algorithm value. */
export function algorithmLabel(value: string): string {
  const found = VERIFY_ALGORITHMS.find((entry) => entry.value === value);
  return found ? found.label : value;
}

/** The digits of a hash with the spaces, colons and dashes taken out. */
export function hashDigits(text: string): string {
  return text.replace(/[\s:-]/g, "").toLowerCase();
}

/** The algorithm a copied hash names by its length, or null. */
export function algorithmFromHash(text: string): string | null {
  const digits = hashDigits(text).length;
  return BY_DIGITS[digits] ?? null;
}

/**
 * What is wrong with the expected-hash field, or null when it can be used.
 *
 * Empty is not wrong: it is how a reader asks for a hash without comparing
 * it. Anything else has to be one hash of the chosen algorithm: hex digits,
 * and as many of them as that algorithm writes.
 */
export function hashProblem(text: string, algorithm: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  const digits = hashDigits(trimmed);
  if (!/^[0-9a-f]*$/i.test(digits)) {
    return "A hash is made of hex digits (0-9 and a-f) only.";
  }
  if (algorithm === "auto" || !DIGITS[algorithm]) {
    if (!BY_DIGITS[digits.length]) {
      return "That is not the length of a CRC32, MD5, SHA-1, SHA-256 or SHA-512 hash.";
    }
    return null;
  }
  const wanted = DIGITS[algorithm];
  if (digits.length !== wanted) {
    return `A ${algorithmLabel(algorithm)} hash has ${wanted} hex digits; this one has ${digits.length}.`;
  }
  return null;
}

/** The number of bytes that have been read, as a fraction of the file. */
export function progressFraction(bytes: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, bytes / total));
}

/** The status as the window writes it. */
export function statusLabel(status: string): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "mismatch":
      return "Mismatch";
    case "calculated":
      return "Calculated";
    default:
      return "Failed";
  }
}

/**
 * The one sentence under a result. A calculated hash is never called verified:
 * there was nothing to compare it with.
 */
export function statusExplanation(status: string): string {
  switch (status) {
    case "verified":
      return "The hash of this file is the one that was expected.";
    case "mismatch":
      return "The hash of this file is not the expected one. The download may be damaged, or the expected hash may belong to another file.";
    case "calculated":
      return "No expected hash was given, so this is what the file is. Nothing was compared.";
    default:
      return "The file could not be read through, so there is nothing to compare.";
  }
}
