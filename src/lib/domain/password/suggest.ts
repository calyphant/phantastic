import { generatePassword, GENERATED_LENGTH } from "./generate.ts";
import { strengthOf } from "./strength.ts";

/**
 * A generated password that the strength bar also rates Strong. A random 12 character password
 * with many repeated characters can rate lower; one that does is drawn again, so what the form
 * offers never looks weaker than it is. It always ends: the cap returns the last draw.
 */
export function suggestPassword(length = GENERATED_LENGTH, attempts = 20): string {
  let password = generatePassword(length);
  for (let i = 1; i < attempts && strengthOf(password).level < 4; i++) {
    password = generatePassword(length);
  }
  return password;
}
