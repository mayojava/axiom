"""Tests for the speech module. Kokoro is not used here: a stand-in plays its part.

Run from servers/:  .venv/bin/python -m unittest discover -s tests -v
"""
import io
import pathlib
import struct
import subprocess
import sys
import threading
import time
import types
import unittest
import wave
from unittest import mock

import speech
from speech import LOADING, Speech, SpeechUnavailable, check_voice, clean_text, settings, to_wav


def nothing_missing(british):
    return None


def quiet(*words):
    """In place of print, so the tests leave the console alone."""


class Kokoro:
    """A stand-in for the builder: it records what it was asked and "says" three samples."""

    def __init__(self, build_error=None, say_error=None, fail_on=None):
        self.built = []   # (voice, device) for each build
        self.said = []    # every text it was asked to say
        self.build_error = build_error
        self.say_error = say_error
        self.fail_on = fail_on   # the one text that say fails on; None fails on every text

    def build(self, voice, device):
        self.built.append((voice, device))
        if self.build_error:
            raise self.build_error
        return self.say

    def say(self, text):
        self.said.append(text)
        if self.say_error and self.fail_on in (None, text):
            raise self.say_error
        return [0.0, 0.5, -0.5]


def loaded(kokoro=None, **given):
    kokoro = kokoro or Kokoro()
    voice = Speech(missing=nothing_missing, build=kokoro.build, log=quiet, **given)
    voice.load()
    return voice, kokoro


class Settings(unittest.TestCase):
    def test_the_defaults(self):
        self.assertEqual(settings({}), {"on": True, "voice": "af_heart", "device": "cpu"})

    def test_off_in_any_case_turns_speech_off(self):
        for value in ("off", "OFF", " Off "):
            self.assertFalse(settings({"SPEECH": value})["on"], value)
        self.assertTrue(settings({"SPEECH": "on"})["on"])

    def test_a_voice_and_a_device_that_were_set_come_through(self):
        self.assertEqual(settings({"SPEECH_VOICE": "bm_george", "SPEECH_DEVICE": "mps"}),
                         {"on": True, "voice": "bm_george", "device": "mps"})


class Voices(unittest.TestCase):
    def test_american_and_british_voices_are_accepted(self):
        check_voice("af_heart")
        check_voice("bm_george")

    def test_a_voice_that_is_not_english_is_refused_and_the_message_says_so(self):
        for voice in ("jf_alpha", "zf_xiaobei", ""):
            with self.assertRaises(ValueError) as refused:
                check_voice(voice)
            self.assertIn("English", str(refused.exception), voice)


class Text(unittest.TestCase):
    def test_it_is_trimmed(self):
        self.assertEqual(clean_text("  Hello there.\n"), "Hello there.")

    def test_nothing_to_say_is_refused(self):
        for text in ("", "   ", "\n\t", None):
            with self.assertRaises(ValueError):
                clean_text(text)

    def test_text_with_no_word_or_number_in_it_is_refused(self):
        # Kokoro makes no sound for these, so they are refused up front instead of failing inside it.
        for text in ("\u2713", "\U0001F44D", "\u2014", "...", "* ** | #", "(\u2022)"):
            with self.assertRaises(ValueError, msg=repr(text)) as refused:
                clean_text(text)
            self.assertIn("no words", str(refused.exception))
        for text in ("5", "\u00e9t\u00e9", "OK \u2713"):
            self.assertEqual(clean_text(text), text)

    def test_six_hundred_characters_is_the_most(self):
        self.assertEqual(len(clean_text("a" * 600)), 600)
        with self.assertRaises(ValueError) as refused:
            clean_text("a" * 601)
        self.assertIn("600", str(refused.exception))


class Wav(unittest.TestCase):
    def test_it_is_a_mono_16_bit_24_kHz_wav_of_the_samples(self):
        with wave.open(io.BytesIO(to_wav([0.0, 1.0, -1.0, 2.0, -2.0]))) as file:
            self.assertEqual((file.getnchannels(), file.getsampwidth(), file.getframerate(), file.getnframes()),
                             (1, 2, 24000, 5))
            self.assertEqual(struct.unpack("<5h", file.readframes(5)), (0, 32767, -32767, 32767, -32767))

    def test_a_sample_that_is_not_a_number_is_silence_not_a_click(self):
        with wave.open(io.BytesIO(to_wav([0.25, float("nan"), float("inf")]))) as file:
            self.assertEqual(struct.unpack("<3h", file.readframes(3)), (8192, 0, 32767))


class Missing(unittest.TestCase):
    """What Kokoro needs, checked before it is built, so that starting installs nothing."""

    def modules(self, pack=True, espeak_error=None):
        asked = []

        def fallback(british):
            asked.append(british)
            if espeak_error:
                raise espeak_error

        spacy = types.SimpleNamespace(util=types.SimpleNamespace(is_package=lambda name: pack and name == "en_core_web_sm"))
        misaki = types.SimpleNamespace(espeak=types.SimpleNamespace(EspeakFallback=fallback))
        return {"spacy": spacy, "misaki": misaki}, asked

    def check(self, british=False, installed=True, **given):
        modules, asked = self.modules(**given)
        with mock.patch.dict(sys.modules, modules), \
                mock.patch("importlib.util.find_spec", return_value=object() if installed else None):
            return speech.missing(british), asked

    def test_with_everything_there_nothing_is_missing(self):
        self.assertEqual(self.check(british=True), (None, [True]))

    def test_no_kokoro_gives_the_command_that_installs_it_and_looks_no_further(self):
        reason, asked = self.check(installed=False, pack=False)
        self.assertIn("Kokoro is not installed on the voice laptop", reason)
        self.assertIn("servers/.venv/bin/python -m pip install kokoro==0.9.4", reason)
        self.assertEqual(asked, [])

    def test_no_language_pack_gives_the_command_that_installs_it(self):
        reason, asked = self.check(pack=False)
        self.assertIn("servers/.venv/bin/python -m spacy download en_core_web_sm", reason)
        self.assertEqual(asked, [])

    def test_an_espeak_that_does_not_load_is_reported_with_its_error(self):
        reason, asked = self.check(espeak_error=OSError("libespeak-ng.dylib not found"))
        self.assertIn("OSError: libespeak-ng.dylib not found", reason)
        self.assertIn("skip words", reason)
        self.assertIn("pip install --force-reinstall espeakng-loader", reason)
        self.assertEqual(asked, [False])


class Loading(unittest.TestCase):
    def test_before_it_has_loaded_it_says_it_is_loading(self):
        voice = Speech(missing=nothing_missing, build=Kokoro().build, log=quiet)
        self.assertEqual(voice.status(), {"ready": False, "detail": LOADING})
        with self.assertRaises(SpeechUnavailable) as refused:
            voice.speak("Hello.")
        self.assertEqual(str(refused.exception), LOADING)

    def test_switched_off_it_builds_nothing_and_says_it_is_off(self):
        voice, kokoro = loaded(on=False)
        self.assertEqual(kokoro.built, [])
        self.assertFalse(voice.status()["ready"])
        self.assertIn("off", voice.status()["detail"])
        self.assertIsNone(voice.load_in_background())

    def test_something_missing_is_the_reason_and_nothing_is_built(self):
        kokoro = Kokoro()
        asked = []

        def pack_missing(british):
            asked.append(british)
            return "The language pack is missing. Install it with: python -m spacy download en_core_web_sm"

        voice = Speech(missing=pack_missing, build=kokoro.build, log=quiet)
        voice.load()
        self.assertEqual(voice.status(), {"ready": False, "detail": "The language pack is missing. Install it with: python -m spacy download en_core_web_sm"})
        self.assertEqual((kokoro.built, asked), ([], [False]))

    def test_a_british_voice_asks_for_the_british_parts(self):
        asked = []
        Speech(voice="bm_george", missing=lambda british: asked.append(british), build=Kokoro().build, log=quiet).load()
        self.assertEqual(asked, [True])

    def test_a_voice_that_is_not_english_is_refused_before_anything_is_built(self):
        voice, kokoro = loaded(voice="jf_alpha")
        self.assertFalse(voice.status()["ready"])
        self.assertIn("English", voice.status()["detail"])
        self.assertEqual(kokoro.built, [])

    def test_a_good_load_is_ready_and_has_said_one_sentence_to_warm_up(self):
        voice, kokoro = loaded(voice="af_bella", device="mps")
        self.assertEqual(voice.status(), {"ready": True, "model": "Kokoro", "voice": "af_bella"})
        self.assertEqual(kokoro.built, [("af_bella", "mps")])
        self.assertEqual(kokoro.said, ["Hello."])

    def test_a_build_that_fails_is_the_reason_and_load_does_not_raise(self):
        voice, _ = loaded(Kokoro(build_error=RuntimeError("no such file: kokoro-v1_0.pth")))
        self.assertFalse(voice.status()["ready"])
        self.assertIn("RuntimeError: no such file: kokoro-v1_0.pth", voice.status()["detail"])

    def test_a_warm_up_that_fails_is_the_reason_too(self):
        voice, _ = loaded(Kokoro(say_error=ValueError("bad voice file")))
        self.assertFalse(voice.status()["ready"])
        self.assertIn("ValueError: bad voice file", voice.status()["detail"])

    def test_loading_in_the_background_ends_ready(self):
        kokoro = Kokoro()
        voice = Speech(missing=nothing_missing, build=kokoro.build, log=quiet)
        thread = voice.load_in_background()
        thread.join(5)
        self.assertTrue(voice.status()["ready"])

    def test_it_says_on_the_console_whether_it_can_speak(self):
        lines = []
        Speech(missing=nothing_missing, build=Kokoro().build, log=lines.append).load()
        Speech(missing=lambda british: "Kokoro is not installed.", build=Kokoro().build, log=lines.append).load()
        self.assertEqual(len(lines), 2)
        self.assertIn("ready", lines[0])
        self.assertIn("Kokoro is not installed.", lines[1])


class Speaking(unittest.TestCase):
    def test_the_text_goes_to_kokoro_unchanged_and_a_wav_comes_back(self):
        voice, kokoro = loaded()
        self.assertEqual(voice.speak("It's 29 degrees."), to_wav([0.0, 0.5, -0.5]))
        self.assertEqual(kokoro.said, ["Hello.", "It's 29 degrees."])

    def test_one_sentence_is_spoken_at_a_time(self):
        inside, most = [0], [0]

        def slow(text):
            inside[0] += 1
            most[0] = max(most[0], inside[0])
            time.sleep(0.05)
            inside[0] -= 1
            return [0.0]

        voice = Speech(missing=nothing_missing, build=lambda voice, device: slow, log=quiet)
        voice.load()
        threads = [threading.Thread(target=voice.speak, args=(f"Sentence {n}.",)) for n in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(5)
        self.assertEqual(most[0], 1)

    def test_a_sentence_that_fails_reaches_the_caller_and_speech_stays_ready(self):
        voice, _ = loaded(Kokoro(say_error=RuntimeError("the model failed"), fail_on="Boom."))
        with self.assertRaises(RuntimeError):
            voice.speak("Boom.")
        self.assertTrue(voice.status()["ready"])
        self.assertEqual(voice.speak("Fine."), to_wav([0.0, 0.5, -0.5]))


class Weight(unittest.TestCase):
    def test_importing_the_module_loads_nothing_heavy(self):
        servers = pathlib.Path(speech.__file__).parent
        found = subprocess.run(
            [sys.executable, "-c", "import sys, speech; print([name for name in ('kokoro', 'torch', 'spacy', 'misaki') if name in sys.modules])"],
            cwd=servers, capture_output=True, text=True, timeout=60)
        self.assertEqual(found.stdout.strip(), "[]", found.stderr)


if __name__ == "__main__":
    unittest.main()
