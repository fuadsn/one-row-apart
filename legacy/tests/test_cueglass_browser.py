"""Call a show across two offline windows and take its subtitles to another player."""
import shutil
from pathlib import Path

import pytest

from one_row_apart.cli import main


def test_two_screen_performance_and_script_handoff(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates both windows")
    assert main(["booth", "--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=executable) as browser:
            context = browser.new_context(offline=True, viewport={"width": 390, "height": 844})
            desk = context.new_page()
            desk.add_init_script("""
                window.callTime = 0;
                Object.defineProperty(performance, 'now', {value: () => window.callTime});
            """)
            errors = []
            desk.on("pageerror", lambda error: errors.append(str(error)))
            desk.goto(url)
            expect = pw.expect
            assert desk.evaluate("document.documentElement.scrollWidth <= innerWidth")
            with desk.expect_popup() as opened:
                desk.locator("#open-screen").click()
            house = opened.value
            house.on("pageerror", lambda error: errors.append(str(error)))
            expect(house.locator("main")).to_have_text("")
            assert house.locator("button, input, textarea, select").count() == 0
            desk.locator("#record").click()
            expect(desk.locator("#edit-script")).to_be_disabled()
            desk.evaluate("window.callTime = 1250")
            desk.keyboard.press("g")
            expect(house.locator("#first")).to_have_text("The last post went out at six.")
            desk.locator(".cue-row").nth(2).click()
            expect(desk.locator("#standby-first")).to_contain_text("hasn’t moved")
            expect(house.locator("#first")).to_have_text("The last post went out at six.")
            desk.evaluate("window.callTime = 4000")
            desk.locator("#go").click()
            expect(house.locator("#second")).to_contain_text("arrêtée")
            desk.evaluate("window.callTime = 6500")
            desk.keyboard.press("b")
            expect(house.locator("main")).to_have_text("")
            desk.evaluate("window.callTime = 8250")
            desk.keyboard.press("b")
            expect(house.locator("#first")).to_contain_text("hasn’t moved")
            desk.evaluate("window.callTime = 9000")
            desk.locator("#language").select_option("translation")
            expect(house.locator("#first")).to_contain_text("arrêtée")
            expect(house.locator("#second")).to_be_empty()
            assert "Inez" not in house.locator("body").inner_text()
            house.close()
            with desk.expect_popup() as reopened:
                desk.locator("#open-screen").click()
            house = reopened.value
            expect(house.locator("#first")).to_contain_text("arrêtée")
            desk.evaluate("window.callTime = 12000")
            desk.locator("#record").click()
            expect(house.locator("main")).to_have_text("")
            with desk.expect_download() as download:
                desk.get_by_role("button", name="Download VTT for Take 1 · The Parcel Room").click()
            vtt = Path(download.value.path()).read_text(encoding="utf-8")
            assert download.value.suggested_filename.endswith(".vtt")
            assert "It’s five to." not in vtt
            # The browser's native timed-text reader must see the gap and the language switch.
            cues = desk.evaluate("""async vtt => {
              const video = document.createElement('video');
              const track = document.createElement('track');
              let timeout;
              const loaded = new Promise((resolve, reject) => {
                timeout = setTimeout(() => reject(Error('Timed text load timed out')), 5000);
                track.onload = resolve;
                track.onerror = () => reject(Error('WebVTT did not load'));
              });
              track.src = URL.createObjectURL(new Blob([vtt], {type: 'text/vtt'}));
              video.append(track);
              document.body.append(video);
              track.track.mode = 'hidden';
              try {
                await loaded;
                return [...track.track.cues].map(c => [c.startTime, c.endTime, c.getCueAsHTML().textContent]);
              } finally {
                clearTimeout(timeout);
                video.remove();
                URL.revokeObjectURL(track.src);
              }
            }""", vtt)
            assert [c[:2] for c in cues] == [[1.25, 4], [4, 6.5], [8.25, 9], [9, 12]]
            assert cues[1][2] == cues[2][2]
            assert cues[-1][2] == "Cette horloge est arrêtée depuis des années."

            desk.locator(".cue-row").first.click()
            desk.locator("#go").click()
            desk.locator("#edit-script").click()
            desk.locator("#source").fill("# Broken\n## Missing cue")
            desk.locator("#apply-script").click()
            expect(desk.locator("#script-message")).to_contain_text("Line 2")
            expect(desk.locator("#show-title")).to_have_text("The Parcel Room")
            expect(house.locator("#first")).to_have_text("La dernière levée était à six heures.")
            script = "# Matinée\n## Doorway\n@ Stage manager only\n<three knocks> & a pause"
            desk.locator("#script-file").set_input_files({
                "name": "matinee.cue.txt", "mimeType": "text/plain", "buffer": script.encode("utf-8")
            })
            expect(desk.locator("#script-message")).to_contain_text("ready to apply")
            with desk.expect_download() as saved:
                desk.locator("#save-script").click()
            handoff = tmp_path / "next.cue.txt"
            saved.value.save_as(handoff)
            assert handoff.read_text(encoding="utf-8") == script
            desk.locator("#apply-script").click()
            expect(desk.locator("#show-title")).to_have_text("Matinée")
            expect(house.locator("main")).to_have_text("")
            desk.locator("#go").click()
            expect(house.locator("#first")).to_have_text("<three knocks> & a pause")
            assert house.locator("three").count() == 0
            assert "Stage manager only" not in house.locator("body").inner_text()
            second_booth = context.new_page()
            second_booth.goto(url)
            second_booth.locator("#edit-script").click()
            second_booth.locator("#script-file").set_input_files(handoff)
            expect(second_booth.locator("#script-message")).to_contain_text("ready to apply")
            second_booth.locator("#apply-script").click()
            expect(second_booth.locator("#standby-first")).to_have_text("<three knocks> & a pause")
            expect(second_booth.locator("#air-state")).to_have_text("Screen dark")
            expect(house.locator("#first")).to_have_text("<three knocks> & a pause")

            house.set_viewport_size({"width": 360, "height": 200})
            desk.locator("#edit-script").click()
            long_line = "界" * 80
            desk.locator("#source").fill("\n".join(
                ["# Four lines", "## Scene", "@ Entrance", long_line, long_line, "| " + long_line, "| " + long_line]
            ))
            desk.locator("#apply-script").click()
            desk.locator("#language").select_option("both")
            desk.locator("#go").click()
            expect(house.locator("#second")).to_have_text(long_line + "\n" + long_line)
            assert house.evaluate("""() => {
              const frame = document.querySelector('main').getBoundingClientRect();
              const words = document.getElementById('words');
              return words.scrollWidth <= Math.ceil(frame.width) &&
                words.getBoundingClientRect().height <= frame.height;
            }""")
            with house.expect_event("close"):
                desk.goto("about:blank")
            assert not errors
