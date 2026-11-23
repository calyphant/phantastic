/** The part of a `superForm` the check needs. */
interface Checkable {
  validateForm(opts: { update: boolean; focusOnError: boolean }): Promise<{ valid: boolean }>;
}

export interface CheckBeforeSend {
  /** Pass as the `superForm` option `onSubmit`. */
  onSubmit: (input: { cancel: () => void }) => Promise<void>;
  /** Attach the form the check runs on; returns it unchanged. */
  attach<F extends Checkable>(form: F): F;
}

/**
 * An `onSubmit` that runs the form's browser check and stops the send when it fails.
 *
 * Superforms skips its own check on a server-action form marked `novalidate`
 * (`superForm.js`, "Client validation": `noValidate` is true when the form is not SPA and has
 * the attribute). The forms keep `novalidate` so the browser's own bubbles do not replace the
 * console's messages, so without this every invalid submit went to the server and came back
 * one round trip later. The server still checks the same schema; this only spares the trip and
 * puts focus on the first field to fix.
 *
 * The handler goes into the options of the very `superForm` it checks, so the form is attached
 * after it is made: `const f = check.attach(superForm(data, { onSubmit: check.onSubmit }))`.
 */
export function checkBeforeSend(): CheckBeforeSend {
  let form: Checkable | null = null;
  return {
    async onSubmit({ cancel }) {
      if (!form) return;
      const result = await form.validateForm({ update: true, focusOnError: true });
      if (!result.valid) cancel();
    },
    attach(next) {
      form = next;
      return next;
    },
  };
}
