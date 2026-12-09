import { test, expect } from '@playwright/test';
async function selectView(page, schedule, view) {
  await schedule.getByRole('button', { name: 'overflow' }).click();
  const viewButton = page.locator('.e-toolbar-pop').getByRole('button', { name: view, exact: true });
  await expect(viewButton).toBeVisible();
  await viewButton.click({ force: true });
}
test('Medical Ride Scheduler renders synthetic rides and switches views', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/tests/syncfusion/fixture.html');
  const schedule = page.locator('.e-schedule'); await expect(schedule).toBeVisible();
  await expect(page.getByText('2 of 2 rides')).toBeVisible();
  await selectView(page, schedule, 'Week');
  await expect(schedule.locator('.e-week-view')).toBeVisible();
  await expect(schedule.locator('.e-appointment').filter({ hasText: 'PW SFQA Rider Alpha' })).toBeVisible();
  expect(errors).toEqual([]);
});

