import os, sys, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3210"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads"

os.makedirs(OUT, exist_ok=True)


def check_overflow(page, label):
    data = page.evaluate(
        "() => ({sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth})"
    )
    ok = data["sw"] <= data["iw"] + 1 and data["bw"] <= data["iw"] + 1
    print(f"[overflow:{label}] {data} -> {'OK' if ok else 'OVERFLOW'}")
    return ok


def main():
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        # ---------- Desktop ----------
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.goto(BASE + "/", wait_until="networkidle")
        page.evaluate("() => document.fonts.ready.then(() => true)")
        time.sleep(0.4)
        check_overflow(page, "desktop-hero")
        page.screenshot(path=os.path.join(OUT, "recallradar-hero-desktop.png"))
        print("saved hero")

        # click the Nutribullet sample
        page.get_by_role("button", name="Check sample: Nutribullet 600 & 900 Series").click()
        page.wait_for_selector(".verdict", timeout=40000)
        page.wait_for_selector(".kit", timeout=40000)
        time.sleep(0.6)
        check_overflow(page, "desktop-result")
        verdict_text = page.locator(".verdict-word").first.inner_text()
        print("verdict word:", verdict_text)
        # screenshot of the whole scan stage (verdict + evidence + folds + claim kit)
        page.locator("#scan").screenshot(path=os.path.join(OUT, "recallradar-result-desktop.png"))
        print("saved result")
        # also measure page total height
        h = page.evaluate("() => document.documentElement.scrollHeight")
        print("desktop page height:", h)

        # sanity: check the clean (NOT FOUND) sample too
        page.get_by_role("button", name="New check").first.click()
        page.get_by_role("button", name="Try a product that isn’t on any recall list →").click()
        page.wait_for_selector(".verdict[data-verdict='NOT FOUND']", timeout=40000)
        print("NOT FOUND sample verdict:", page.locator(".verdict-word").first.inner_text())
        time.sleep(0.3)
        page.locator("#scan").screenshot(path=os.path.join(OUT, "recallradar-notfound-desktop.png"))

        # HALO CHECK DETAILS sample
        page.get_by_role("button", name="New check").first.click()
        page.get_by_role("button", name="Check sample: HALO Lipstick Power Bank").click()
        page.wait_for_selector(".verdict[data-verdict='CHECK DETAILS']", timeout=40000)
        print("HALO sample verdict:", page.locator(".verdict-word").first.inner_text())
        time.sleep(0.3)
        page.locator("#scan").screenshot(path=os.path.join(OUT, "recallradar-checkdetails-desktop.png"))
        ctx.close()

        # ---------- Mobile ----------
        mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        mpage = mctx.new_page()
        mpage.on("console", lambda m: errors.append(f"mobile console.{m.type}: {m.text}") if m.type == "error" else None)
        mpage.on("pageerror", lambda e: errors.append(f"mobile pageerror: {e}"))
        mpage.goto(BASE + "/", wait_until="networkidle")
        mpage.evaluate("() => document.fonts.ready.then(() => true)")
        time.sleep(0.4)
        check_overflow(mpage, "mobile-hero")
        mpage.get_by_role("button", name="Check sample: DEWALT 10\" Circular Saw Blade").click()
        mpage.wait_for_selector(".verdict", timeout=40000)
        mpage.wait_for_selector(".kit", timeout=40000)
        time.sleep(0.6)
        check_overflow(mpage, "mobile-result")
        # viewport shot at the verdict
        mpage.locator(".verdict").scroll_into_view_if_needed()
        time.sleep(0.4)
        mpage.screenshot(path=os.path.join(OUT, "recallradar-mobile.png"))
        # full result for the record
        mpage.locator("#scan").screenshot(path=os.path.join(OUT, "recallradar-mobile-result-full.png"))
        print("mobile verdict:", mpage.locator(".verdict-word").first.inner_text())
        mctx.close()
        browser.close()

    print("console/page errors:", len(errors))
    for e in errors:
        print("  ERR:", e)


if __name__ == "__main__":
    main()
