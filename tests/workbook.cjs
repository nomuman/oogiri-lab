const assert = require("node:assert/strict");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
const { chromium, webkit } = require("playwright");

for (const engine of [chromium, webkit]) {
  test(`${engine.name()} shows only the prompt and today's second draft`, async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true, viewport: { width: 320, height: 640 } });
    await page.goto(pathToFileURL("practice/workbook.html").href);
    const preview = page.locator("#read");
    const draft = page.getByLabel("決め手を残した二稿");
    const text = "「昨日の改札ですよ」\n<em>切符を裏返す。</em>";
    await draft.fill("   ");
    assert.ok(await preview.isHidden());
    await draft.fill(text);
    await page.getByLabel("相手が最初に言いそうなこと").fill("予想は秘密");
    await preview.press("Enter");
    const reading = page.getByRole("dialog");
    assert.match(await reading.innerText(), /ポケットの中の切符/);
    assert.doesNotMatch(await reading.innerText(), /予想/);
    assert.equal(await reading.locator("p").textContent(), text);
    assert.equal(await page.getByRole("textbox").count(), 0);
    await page.keyboard.press("Escape");
    assert.ok(await preview.evaluate(button => document.activeElement === button));
    assert.equal(await draft.inputValue(), text);
    await page.locator("#next").click();
    assert.ok(await preview.isHidden());
    await draft.fill("靴".repeat(800));
    await preview.click();
    const subject = reading.getByRole("heading");
    assert.ok(await subject.evaluate(heading => {
      const box = heading.getBoundingClientRect();
      return document.activeElement === heading && box.top >= 0 && box.bottom <= innerHeight;
    }));
    assert.equal(await reading.evaluate(dialog => dialog.scrollTop), 0);
    assert.equal(await reading.evaluate(dialog => dialog.scrollWidth), 320);
    // A close event is queued. Reopening before it runs must not blank the new text.
    await reading.evaluate(dialog => new Promise(resolve => {
      dialog.addEventListener("close", () => resolve(), { once: true });
      dialog.close();
      document.getElementById("read").click();
    }));
    assert.equal(await reading.locator("p").textContent(), "靴".repeat(800));
    await page.keyboard.press("Tab");
    assert.ok(await page.locator("#back").evaluate(button => document.activeElement === button));
    await page.keyboard.press("Enter");
    await reading.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await page.locator("#show").click();
    assert.match(await page.locator("#copyarea").inputValue(), /予想は秘密/);
  });
}

for (const engine of [chromium, webkit]) {
  test(`${engine.name()} passes only the answer and keeps the reader's unexpected choice ephemeral`, async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true, viewport: { width: 320, height: 640 } });
    page.setDefaultTimeout(4000);
    await page.goto(pathToFileURL("practice/workbook.html").href);
    await page.getByLabel("相手が最初に言いそうなこと").fill("予想を秘密に");
    const draft = page.getByLabel("決め手を残した二稿");
    await draft.fill(" ");
    assert.ok(await page.locator("#guess").isHidden());
    const answer = "Yesterday is still valid.\n<img src=x>";
    await page.locator("#english").click();
    await page.locator("#jumpDraft").click();
    assert.ok(await draft.evaluate(n => document.activeElement === n));
    await draft.fill(answer);
    await page.locator("#guess").press("Enter");
    const dialog = page.getByRole("dialog");
    assert.equal(await dialog.locator("#reply").textContent(), answer);
    assert.doesNotMatch(await dialog.innerText(), /予想を秘密に/);
    assert.equal(await dialog.locator("img").count(), 0);
    const list = dialog.locator("#options button");
    const scenes = await list.allTextContents();
    assert.equal(new Set(scenes).size, 3);
    assert.ok(scenes.some(s => s.includes("ticket")));
    const other = scenes.find(s => !s.includes("ticket"));
    await list.nth(scenes.indexOf(other)).click();
    assert.match(await dialog.locator("#reveal").innerText(), /ticket/);
    assert.ok((await dialog.locator("#reveal").innerText()).includes(other));
    assert.equal(await dialog.evaluate(n => n.scrollWidth), 320);
    await page.keyboard.press("Escape");
    assert.equal(await draft.inputValue(), answer);
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await page.locator("#guess").click();
    assert.equal(await dialog.locator("#reveal").textContent(), "");
    await page.locator("#return").click();
    await page.locator("#english").click();
    await page.locator("#guess").click();
    await dialog.getByRole("button", { name:/ポケットの中の切符/ }).click();
    assert.match(await dialog.locator("#reveal").innerText(), /同じ/);
    await page.locator("#return").click();
    await page.locator("#next").click();
    assert.ok(await page.locator("#guess").isHidden());
  });
}
