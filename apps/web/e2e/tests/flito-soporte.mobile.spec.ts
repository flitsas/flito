// Épica #15202 (PR 4) — Soporte en teléfono: tarjetas en la bandeja, orden de la ficha y nada se desborda.
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs } from '../helpers/auth';
import { agente, mockSoporte } from '../helpers/soporte';

const sinDesborde = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('bandeja y crear: sin desborde y con «Tomar» a mano', async ({ page }) => {
  await mockSoporte(page);
  await loginAs(page, agente());
  await page.goto('/flito/soporte');
  await expect(page.getByRole('button', { name: 'Tomar el ticket 100042' })).toBeVisible();
  await sinDesborde(page);
  await page.getByRole('button', { name: 'Crear ticket' }).click();
  const modal = page.getByRole('dialog', { name: 'Crear ticket' });
  await modal.getByRole('button', { name: /Agregar más datos/ }).click();
  await sinDesborde(page);
  const [crear, volver] = await Promise.all(['Crear ticket', 'Volver'].map((n) => modal.getByRole('button', { name: n, exact: true }).boundingBox()));
  expect(crear!.y).toBeLessThan(volver!.y);
});

test('ficha: lo que reportó, quién, datos y bitácora, en ese orden', async ({ page }) => {
  await mockSoporte(page);
  await loginAs(page, agente());
  await page.goto('/flito/soporte/tickets/100046');
  await expect(page.getByRole('list', { name: /^Bitácora/ })).toBeVisible();
  const y = await Promise.all(['Lo que reportó', 'Quién lo reportó', 'Datos', 'Bitácora'].map(async (n) => (await page.getByRole('heading', { name: n, exact: true }).boundingBox())!.y));
  expect([...y].sort((a, b) => a - b)).toEqual(y);
  await sinDesborde(page);
  await page.getByRole('button', { name: 'Escribir al cliente' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await sinDesborde(page);
});
