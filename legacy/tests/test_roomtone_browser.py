"""Drive the editor as two producers with the browser network switched off."""

import io
import shutil
import struct
import wave

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra drives the Roomtone controls")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with playwright.chromium.launch(executable_path=executable) as app:
            yield app


@pytest.fixture
def desk(browser, capsys):
    assert main(["radio", "--no-browser"]) == 0
    url = capsys.readouterr().out.split("Radio editor  ")[1].strip()
    with browser.new_context(offline=True) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.get_by_label("Piece title")).to_have_value("The last ferry")
        yield page
        assert not errors


def download(page, action, directory):
    with page.expect_download() as event:
        page.get_by_role("button", name=action, exact=True).click()
    path = directory / event.value.suggested_filename
    event.value.save_as(path)
    return path


def test_playable_master_and_editable_tapes_reach_a_second_producer(desk, browser, tmp_path):
    page = desk
    expect(page.get_by_label("Program length")).to_have_text("0:05.685")
    page.get_by_role("button", name="Play mix", exact=True).click()
    page.wait_for_function("document.querySelector('audio').readyState >= 2")
    assert page.locator("audio").evaluate("a => a.duration") == pytest.approx(5.685)
    master = download(page, "Download WAV", tmp_path).read_bytes()
    with wave.open(io.BytesIO(master), "rb") as recording:
        assert recording.getnframes() == 272880
    project = download(page, "Save project", tmp_path)

    with browser.new_context(offline=True) as second:
        other = second.new_page()
        other.goto(page.url)
        other.get_by_role("button", name="New piece").click()
        other.locator("#project-file").set_input_files(project)
        expect(other.get_by_label("Piece title")).to_have_value("The last ferry")
        assert download(other, "Download WAV", tmp_path).read_bytes() == master
        other.get_by_role("button", name="Cut 2, Pier announcement").click()
        other.get_by_role("button", name="Listen to selection").click()
        expect(other.locator("#playing")).to_have_text("Selection · Pier announcement")
        other.get_by_role("button", name="Move earlier").click()
        expect(other.get_by_role("button", name="Cut 1, Pier announcement")).to_be_visible()
        assert download(other, "Download WAV", tmp_path).read_bytes() != master
        other.get_by_role("button", name="Undo edit").click()
        assert download(other, "Download WAV", tmp_path).read_bytes() == master


def test_import_trim_and_mix_a_new_recording_even_after_a_bad_batch(desk, tmp_path):
    page = desk
    page.get_by_role("button", name="New piece").click()
    expect(page.get_by_role("button", name="Play mix")).to_be_disabled()
    tape = tmp_path / "Room mic.wav"
    with wave.open(str(tape), "wb") as wav:
        wav.setparams((2, 2, 24000, 0, "NONE", "not compressed"))
        wav.writeframes(struct.pack("<hh", 100, 300) * 24000)
    broken = tmp_path / "bad.wav"
    broken.write_bytes(b"not a recording")
    page.locator("#tapes").set_input_files([tape, broken])
    expect(page.locator("#notice")).to_contain_text("bad.wav")
    expect(page.locator("#sources li")).to_have_count(0)
    page.locator("#tapes").set_input_files(tape)
    expect(page.get_by_role("heading", name="Room mic")).to_be_visible()
    page.get_by_label("Piece title").fill("Open microphone")
    page.get_by_label("In (s)", exact=True).fill("0.25")
    page.get_by_label("Out (s)", exact=True).fill("0.75")
    page.get_by_role("button", name="Add cut", exact=True).click()
    expect(page.get_by_label("Program length")).to_have_text("0:00.500")

    page.get_by_label("Sound bed", exact=True).select_option(label="Room mic")
    page.get_by_label("Bed level (%)", exact=True).fill("50")
    page.get_by_label("Bed level (%)", exact=True).press("Tab")
    master = download(page, "Download WAV", tmp_path)
    assert master.name == "open-microphone.wav"
    with wave.open(str(master), "rb") as result:
        assert result.getnframes() == 24000
        assert result.readframes(24000) == struct.pack("<h", 300) * 24000

    page.get_by_label("Out (s)", exact=True).fill("0.1")
    expect(page.get_by_role("button", name="Update cut")).to_be_disabled()
    expect(page.locator("#trim-error")).to_be_visible()
    page.get_by_label("Out (s)", exact=True).fill("0.5")
    page.get_by_role("button", name="Update cut").click()
    expect(page.get_by_label("Program length")).to_have_text("0:00.250")
    page.locator("#project-file").set_input_files(broken)
    expect(page.locator("#notice")).to_contain_text("Roomtone version")
    expect(page.get_by_label("Piece title")).to_have_value("Open microphone")
    page.get_by_role("button", name="Remove cut").click()
    expect(page.get_by_role("button", name="Download WAV")).to_be_disabled()
    page.get_by_role("button", name="Undo edit").click()
    expect(page.get_by_label("Program length")).to_have_text("0:00.250")
