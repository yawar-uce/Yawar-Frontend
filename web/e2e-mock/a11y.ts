import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export interface A11yOptions {
  /** CSS selectors of regions to leave out (use sparingly and say why in a comment). */
  exclude?: string[];
  /** Restricts the scan to these selectors. */
  include?: string[];
}

/**
 * Fails when axe finds a serious or critical WCAG 2.0 to 2.2 A/AA violation on the page as it is now. Lists the rule id
 * and the target of every offending node. Reuse it in every e2e, in each theme and each open dialog worth checking.
 */
export async function expectNoSeriousA11yViolations(page: Page, options: A11yOptions = {}): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  for (const selector of options.include ?? []) builder = builder.include(selector);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  const { violations } = await builder.analyze();

  const serious = violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .flatMap((violation) =>
      violation.nodes.map((node) => `${violation.id} (${violation.impact}): ${node.target.join(' ')}`),
    );

  expect(serious, `Serious or critical accessibility violations:\n${serious.join('\n')}`).toEqual([]);
}
