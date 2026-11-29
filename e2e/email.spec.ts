import { expect, test } from "@playwright/test";

test("регистрация и восстановление доступны без входа", async ({ page }) => {
  await page.goto("/profile");
  await page.getByRole("link", { name: "Создать аккаунт" }).click();
  await expect(page.getByRole("heading", { name: "Ваш маленький мир." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Продолжить через Telegram" })).toBeDisabled();
  await expect(page.getByLabel("Ваше имя")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Создать аккаунт', exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole("link", { name: "Войти", exact: true }).click();
  await page.getByRole("link", { name: "Забыли пароль?" }).click();
  await expect(page.getByRole("button", { name: "Получить письмо" })).toBeVisible();
});

test("на компьютере Escape возвращает на предыдущий уровень и сохраняет ввод", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/profile/login?next=/profile/orders");
  await page.getByRole("link", { name: "Создать аккаунт" }).click();
  const email = page.getByLabel("Электронная почта");
  await email.fill("visitor@example.test");
  await email.press("Escape");
  await expect(email).toHaveValue("visitor@example.test");
  await page.getByRole("heading", { name: "Ваш маленький мир." }).click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/profile\/login\?next=%2Fprofile%2Forders$/);
  await expect(page.getByRole("heading", { name: "С возвращением." })).toBeVisible();
});

test.describe("браузер без JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("показывает требование включить JavaScript вместо обещания рабочего входа", async ({ page }) => {
    const response=await page.goto("/profile/login");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("alert")).toContainText("включите JavaScript");
  });
});

test("неверный пароль не открывает сессию и не мешает переходу в каталог", async ({page,baseURL})=>{
  expect(new URL(baseURL!).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  await page.goto('/profile/login');
  await page.getByLabel('Электронная почта').fill('phase23-no-account@roomlet.local');
  await page.getByLabel('Пароль',{exact:true}).fill('test-password');
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Проверьте почту и пароль'})).toBeVisible();
  await page.goto('/catalog');await expect(page.getByRole('heading',{name:'Каталог',exact:true})).toBeVisible();
});
