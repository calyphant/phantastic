import axe from "axe-core";
import { expect } from "vitest";

/**
 * Run axe over a rendered container in the browser project and fail with one line per violation
 * (`rule-id: target, target`), so the failure names what to fix instead of a bare count.
 *
 * `region` is off: it asks that all page content sit in a landmark, which is the shell's job and
 * which a component rendered alone, or portalled to `body`, cannot meet. The shell e2e checks
 * whole pages with every rule on.
 */
export async function expectNoAxeViolations(container: Element): Promise<void> {
  const { violations } = await axe.run(container, {
    resultTypes: ["violations"],
    rules: { region: { enabled: false } },
  });
  const lines = violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`
  );
  expect(lines, "axe violations").toEqual([]);
}
