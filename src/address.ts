/*
 * The package's one check of an email address. It is not exported from the
 * package. It calls isEmailAddress of @elements/app, and then requires the
 * bare address with no name and a dot after the `@`.
 */

import { isEmailAddress as isOneAddress } from "@elements/app";

/** The most characters an email address has. */
export const EMAIL_ADDRESS_MAX_LENGTH = 254;

/*
 * A character a mail program reads as more than one address, a name, a
 * comment or a new header line: whitespace, a control character, a comma,
 * a semicolon, a colon, angle and square brackets, parentheses, a double
 * quote and a backslash. The expression is one character class, so it
 * reads each character once.
 */
const NOT_IN_AN_ADDRESS = /[\s\u0000-\u001f\u007f-\u009f\u2028\u2029,;:<>()[\]"\\]/;

/**
 * Whether the value is exactly one email address: text of at most 254
 * characters, one `@` with text on both sides, a dot in the text after the
 * `@`, and no whitespace, control character, comma, semicolon, colon,
 * bracket, parenthesis, double quote or backslash. `"a@x.test, b@y.test"`
 * and an address followed by a new line are not. The length is checked
 * before the text is read.
 */
export function isEmailAddress(value: unknown): value is string {
  if (typeof value !== "string" || value.length > EMAIL_ADDRESS_MAX_LENGTH) {
    return false;
  }

  // The app's check says the text is one mailbox, which may have a name:
  // `Ana <ana@example.com>`. This package stores the bare address, so the
  // text is also an address with nothing around it.
  if (!isOneAddress(value) || NOT_IN_AN_ADDRESS.test(value)) {
    return false;
  }

  const at = value.indexOf("@");

  if (at <= 0 || at !== value.lastIndexOf("@")) {
    return false;
  }

  const dot = value.indexOf(".", at + 2);

  return dot > 0 && dot < value.length - 1;
}
