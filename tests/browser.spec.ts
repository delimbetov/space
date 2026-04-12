import { expect, test } from '@playwright/test';

test('logic mode renders the control surface and legend', async ({ page }) => {
  await page.goto('/?testMode=logic');

  await expect(page.getByRole('heading', { name: 'Solar System' })).toBeVisible();
  await expect(page.getByTestId('test-mode-pill')).toHaveText('Logic test mode');
  await expect(page.getByTestId('test-scene')).toBeVisible();

  const legendText = await page.getByTestId('planet-legend').textContent();

  for (const planet of ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']) {
    expect(legendText).toContain(planet);
  }
});

test('pause toggle and speed slider update the UI state', async ({ page }) => {
  await page.goto('/?testMode=logic');

  const pauseToggle = page.getByTestId('pause-toggle');
  const speedSlider = page.getByTestId('speed-slider');
  const speedReadout = page.getByTestId('speed-readout');

  await expect(pauseToggle).toHaveText('Pause');
  await pauseToggle.click();
  await expect(pauseToggle).toHaveText('Resume');
  await pauseToggle.click();
  await expect(pauseToggle).toHaveText('Pause');

  await speedSlider.fill('2.4');
  await expect(speedReadout).toHaveText('2.4x');
});

test('real route boots without unsupported or launch-failed states', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });

  await page.goto('/');

  await Promise.race([
    page.locator('canvas').first().waitFor({ state: 'visible', timeout: 10000 }),
    page.getByText('This solar system demo needs WebGPU support.').waitFor({ state: 'visible', timeout: 10000 }),
    page.getByText('Unable to start the solar system demo.').waitFor({ state: 'visible', timeout: 10000 })
  ]);

  const unsupportedVisible = await page.getByText('This solar system demo needs WebGPU support.').isVisible();
  const failedVisible = await page.getByText('Unable to start the solar system demo.').isVisible();

  expect(
    unsupportedVisible || failedVisible,
    `Expected the real route to boot successfully. Console errors: ${errors.join(' | ') || 'none'}`
  ).toBeFalsy();

  await expect(page.locator('canvas').first()).toBeVisible();
});
