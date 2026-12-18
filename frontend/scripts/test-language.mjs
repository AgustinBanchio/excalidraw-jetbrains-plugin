export async function testLanguage(page) {
  const url = new URL(page.url());
  const languagePage = await page.context().browser().newPage();
  try {
    for (const [languageTag, label] of [["zh-CN", "矩形"], ["ja", "矩形"], ["de-AT", "Rechteck"], ["xx", "Rectangle"], ["", "Rectangle"]]) {
      url.search = languageTag ? `?lang=${encodeURIComponent(languageTag)}` : "";
      await languagePage.goto(url.href);
      await languagePage.waitForFunction(
        expected => document.querySelector('[data-testid="toolbar-rectangle"]')?.getAttribute("aria-label") === expected,
        label, { timeout: 5000 }
      );
    }
  } finally {
    await languagePage.close();
  }
  console.log("The canvas starts in the IDE language and falls back to English.");
}
