import { test, expect } from '@playwright/test';
async function selectView(page, schedule, view) {
  await schedule.getByRole('button', { name: 'overflow' }).click();
  const viewButton = page.locator('.e-toolbar-pop').getByRole('button', { name: view, exact: true });
  await expect(viewButton).toBeVisible();
  await viewButton.click({ force: true });
}
test('Medical Ride Scheduler renders synthetic rides, switches views and opens ride details', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/tests/syncfusion/fixture.html');
  const schedule = page.locator('.e-schedule'); await expect(schedule).toBeVisible();
  await expect(page.getByText('2 of 2 rides')).toBeVisible();
  const range = schedule.locator('.e-date-range');
  await selectView(page, schedule, 'Week');
  await expect(schedule.locator('.e-week-view')).toBeVisible();
  const appointment = schedule.locator('.e-appointment').filter({ hasText: 'PW SFQA Rider Alpha' });
  await expect(appointment).toBeVisible();
  await page.getByRole('button', { name: /PW SFQA Rider Alpha - Clinic Visit/ }).click();
  const details = page.locator('.fixed.inset-0').filter({ hasText: 'Ride Details' });
  await expect(details.getByText('Ride Details', { exact: true })).toBeVisible();
  await expect(details).toContainText('PW SFQA Rider Alpha');
  await details.getByRole('button', { name: 'Edit', exact: true }).click();
  await details.locator('select').first().selectOption('in_progress');
  await details.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(details).toHaveCount(0);
  const updates = await page.evaluate(() => window.__syncfusionFixtureUpdates || []);
  expect(updates).toHaveLength(1);
  expect(updates[0].reference).toEqual(['medicalRideSchedule', 'fixture-ride-01']);
  expect(updates[0].payload.status).toBe('in_progress');
  const initialDate = await schedule.evaluate(element => element.ej2_instances[0].selectedDate.toDateString());
  await schedule.locator('.e-toolbar-item.e-next button').evaluate(button => button.click());
  await expect.poll(() => schedule.evaluate(element => element.ej2_instances[0].selectedDate.toDateString())).not.toBe(initialDate);
  await schedule.locator('.e-toolbar-item.e-prev button').evaluate(button => button.click());
  await expect.poll(() => schedule.evaluate(element => element.ej2_instances[0].selectedDate.toDateString())).toBe(initialDate);
  await schedule.locator('.e-toolbar-item.e-today button').evaluate(button => button.click());
  await expect.poll(() => schedule.evaluate(element => element.ej2_instances[0].selectedDate.toDateString()))
    .toBe(await page.evaluate(() => new Date().toDateString()));
  expect(errors).toEqual([]);
});

test('Medical Ride Scheduler creates a fixture ride from the schedule form without notifying drivers', async ({ page }) => {
  await page.goto('/tests/syncfusion/fixture.html');
  await page.getByRole('button', { name: 'New Ride' }).click();
  await expect(page.getByRole('heading', { name: 'Schedule New Medical Ride' })).toBeVisible();
  await page.getByPlaceholder('Enter patient ID').fill('PW SFQA Created Rider');
  await page.locator('select').nth(0).selectOption('Dialysis');
  const appointmentDate = new Date(Date.now() + 2 * 86400000);
  appointmentDate.setHours(10, 0, 0, 0);
  const dateTimeLocal = [appointmentDate.getFullYear(), String(appointmentDate.getMonth() + 1).padStart(2, '0'), String(appointmentDate.getDate()).padStart(2, '0')].join('-') + 'T10:00';
  await page.locator('input[type="datetime-local"]').fill(dateTimeLocal);
  await page.getByPlaceholder('Enter pickup address...').fill('100 Synthetic Pickup Street');
  await page.getByPlaceholder('Enter destination address...').fill('200 Synthetic Clinic Road');
  await page.getByText('Automatically notify nearby drivers').click();
  await page.getByRole('button', { name: 'Schedule Ride' }).click();
  await expect.poll(() => page.evaluate(() => window.__syncfusionFixtureCreates?.length || 0)).toBe(1);
  const created = await page.evaluate(() => window.__syncfusionFixtureCreates[0]);
  expect(created.reference).toEqual(['medicalRideSchedule']);
  expect(created.payload).toMatchObject({
    patientId: 'PW SFQA Created Rider',
    appointmentType: 'Dialysis',
    status: 'assigned',
    pickupLocation: { address: '100 Synthetic Pickup Street' },
    dropoffLocation: { address: '200 Synthetic Clinic Road' },
  });
  expect(new Date(created.payload.appointmentDateTime).getTime()).toBeGreaterThan(Date.now());
});

