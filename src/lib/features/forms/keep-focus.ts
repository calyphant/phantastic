/**
 * A form button's `onpointerdown`: pressing it keeps focus in the field being edited.
 *
 * Otherwise the press blurs the field, its blur check shows an error above the button, the
 * button moves down under the pointer, and the browser fires no `click` (solution archive:
 * superforms-spa-form-defaults-and-blur-validation). Keyboard use is unchanged, and a submit
 * still runs the whole check.
 */
export const keepFocus = (event: PointerEvent): void => event.preventDefault();
