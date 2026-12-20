"""Pictures attached to a message: what is accepted, where it is saved, and what the model is sent."""

import base64
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
with patch.dict(os.environ, {"OMLX_API_KEY": "test", "MODEL": "test", "TAVILY_API_KEY": "test"}):
    from app import pictures
    from app.tools import files

# The first bytes of each kind of file. Axiom never decodes a picture, so these are enough.
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24
JPEG = b"\xff\xd8\xff\xe0" + b"\x01" * 24
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x02" * 16
GIF = b"GIF89a" + b"\x03" * 24
HEIC = b"\x00\x00\x00\x18ftypheic" + b"\x04" * 16
TEXT = b"just some words\n"
MB = 1024 * 1024


def data_url(mime, data):
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


class InAWorkspace(unittest.TestCase):
    """Each test gets an empty workspace of its own, so the real one is never touched."""

    def setUp(self):
        self.workspace = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)
        moved = patch.object(files, "WORKSPACE", self.workspace)
        moved.start()
        self.addCleanup(moved.stop)

    def put(self, name, data):
        path = self.workspace / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return name

    def refused(self, call, *args):
        with self.assertRaises(pictures.PictureError) as raised:
            call(*args)
        return raised.exception


class Kind(unittest.TestCase):
    def test_a_file_is_known_by_its_first_bytes(self):
        self.assertEqual([pictures.kind(data) for data in (PNG, JPEG, WEBP, GIF)], ["png", "jpg", "webp", "gif"])
        self.assertEqual(pictures.kind(b"GIF87a" + b"\x00" * 8), "gif")

    def test_an_iphone_photo_is_recognised_so_it_can_be_named(self):
        self.assertEqual(pictures.kind(HEIC), "heic")

    def test_anything_else_is_not_a_picture(self):
        for data in (TEXT, b"", b"RIFF\x24\x00\x00\x00WAVEfmt ", b"\x89PN"):
            self.assertIsNone(pictures.kind(data), data)


class Saving(InAWorkspace):
    def test_a_picture_is_saved_in_uploads_under_its_own_name(self):
        name = pictures.save("garden.png", PNG)
        self.assertRegex(name, r"^uploads/garden-[0-9a-f]{6}\.png$")
        self.assertEqual((self.workspace / name).read_bytes(), PNG)

    def test_the_name_never_chooses_the_folder(self):
        for offered in ("../../etc/x.png", "/etc/x.png", "..\\..\\x.png", "uploads/../../x.png"):
            name = pictures.save(offered, PNG)
            self.assertRegex(name, r"^uploads/x-[0-9a-f]{6}\.png$", offered)
            self.assertEqual((self.workspace / name).resolve().parent, self.workspace / "uploads")
        self.assertEqual(sorted(path.name for path in self.workspace.iterdir()), ["uploads"])

    def test_an_odd_name_is_cleaned(self):
        self.assertRegex(pictures.save("my photo (1).JPG", JPEG), r"^uploads/my-photo-1-[0-9a-f]{6}\.jpg$")
        self.assertRegex(pictures.save("", PNG), r"^uploads/picture-[0-9a-f]{6}\.png$")
        self.assertRegex(pictures.save(".png", PNG), r"^uploads/png-[0-9a-f]{6}\.png$")
        self.assertRegex(pictures.save("…….png", PNG), r"^uploads/picture-[0-9a-f]{6}\.png$")
        self.assertRegex(pictures.save("a" * 90 + ".webp", WEBP), r"^uploads/a{40}-[0-9a-f]{6}\.webp$")

    def test_the_kind_comes_from_the_bytes_and_not_the_name(self):
        self.assertTrue(pictures.save("photo.png", JPEG).endswith(".jpg"))
        self.assertTrue(pictures.save("clip.jpeg", GIF).endswith(".gif"))

    def test_two_pictures_with_one_name_are_both_kept(self):
        first, second = pictures.save("shot.png", PNG), pictures.save("shot.png", PNG + b"more")
        self.assertNotEqual(first, second)
        self.assertEqual((self.workspace / first).read_bytes(), PNG)

    def test_a_picture_of_exactly_twenty_megabytes_is_taken_and_one_byte_more_is_not(self):
        self.assertTrue(pictures.save("big.png", PNG + b"\x00" * (20 * MB - len(PNG))))
        error = self.refused(pictures.save, "bigger.png", PNG + b"\x00" * (20 * MB - len(PNG) + 1))
        self.assertEqual((error.status, str(error)), (413, "That picture is larger than 20 MB."))

    def test_what_is_not_a_picture_is_refused_whatever_it_is_called(self):
        error = self.refused(pictures.save, "notes.png", TEXT)
        self.assertEqual(error.status, 415)
        self.assertIn("PNG, JPEG, WebP or GIF", str(error))
        self.assertEqual(self.refused(pictures.save, "nothing.png", b"").status, 400)

    def test_an_iphone_photo_is_refused_with_what_to_do(self):
        error = self.refused(pictures.save, "IMG_0001.HEIC", HEIC)
        self.assertEqual(error.status, 415)
        self.assertIn("HEIC", str(error))
        self.assertIn("JPEG", str(error))

    def test_nothing_is_written_when_a_file_is_refused(self):
        for data in (TEXT, b"", HEIC):
            self.refused(pictures.save, "x.png", data)
        self.assertEqual(list(self.workspace.rglob("*.*")), [])


class Checking(InAWorkspace):
    def test_a_message_without_pictures_has_none(self):
        self.assertEqual(pictures.check(None), [])
        self.assertEqual(pictures.check([]), [])

    def test_saved_pictures_are_accepted_by_name_in_order(self):
        names = [pictures.save("one.png", PNG), pictures.save("two.jpg", JPEG)]
        self.assertEqual(pictures.check(names), names)

    def test_any_picture_in_the_workspace_may_be_named(self):
        self.assertEqual(pictures.check([self.put("chart.png", PNG)]), ["chart.png"])
        self.assertEqual(pictures.check([self.put("made/banner.webp", WEBP), "./chart.png"]), ["made/banner.webp", "chart.png"])

    def test_what_is_not_a_list_of_names_is_refused(self):
        for names in ("uploads/a.png", {"file": "a.png"}, [1], [None], [["a.png"]]):
            self.assertIn("Attach them again", str(self.refused(pictures.check, names)), repr(names))

    def test_more_than_four_are_refused(self):
        names = [pictures.save(f"{n}.png", PNG) for n in range(5)]
        self.assertEqual(pictures.check(names[:4]), names[:4])
        self.assertIn("up to 4 pictures", str(self.refused(pictures.check, names)))

    def test_a_name_outside_the_workspace_is_refused(self):
        outside = self.workspace.parent / "axiom-test-outside.png"
        outside.write_bytes(PNG)
        self.addCleanup(outside.unlink)
        for name in ("../axiom-test-outside.png", str(outside)):
            self.assertIn("not in the workspace", str(self.refused(pictures.check, [name])), name)

    def test_a_missing_file_a_folder_and_a_file_that_is_no_picture_are_refused(self):
        self.put("notes.png", TEXT)
        (self.workspace / "uploads").mkdir()
        for name in ("uploads/gone.png", "uploads", "notes.png", ""):
            error = self.refused(pictures.check, [name])
            self.assertIn("not in the workspace", str(error), name)


class ForTheModel(InAWorkspace):
    def test_messages_without_pictures_are_passed_on_as_they_are(self):
        history = [{"role": "system", "content": "rules"}, {"role": "user", "content": "hello"},
                   {"role": "assistant", "content": "hi"}]
        sent = pictures.for_model(history)
        self.assertEqual(sent, history)
        for was, now in zip(history, sent):
            self.assertIs(now, was)
        self.assertFalse(pictures.any_in(history))

    def test_a_picture_goes_before_the_words_with_its_number_and_name(self):
        name = pictures.save("garden.png", PNG)
        history = [{"role": "user", "content": "What plant is this?", "pictures": [name]}]
        self.assertTrue(pictures.any_in(history))
        (sent,) = pictures.for_model(history)
        self.assertEqual(sent, {"role": "user", "content": [
            {"type": "text", "text": f"Attached picture 1, saved in the workspace as {name}:"},
            {"type": "image_url", "image_url": {"url": data_url("image/png", PNG)}},
            {"type": "text", "text": "What plant is this?"},
        ]})

    def test_several_pictures_are_numbered_in_the_order_they_were_attached(self):
        first, second = pictures.save("jacket.jpg", JPEG), pictures.save("person.webp", WEBP)
        (sent,) = pictures.for_model([{"role": "user", "content": "Put the jacket on the person.", "pictures": [first, second]}])
        self.assertEqual([part["type"] for part in sent["content"]], ["text", "image_url", "text", "image_url", "text"])
        self.assertEqual(sent["content"][0]["text"], f"Attached picture 1, saved in the workspace as {first}:")
        self.assertEqual(sent["content"][1]["image_url"]["url"], data_url("image/jpeg", JPEG))
        self.assertEqual(sent["content"][2]["text"], f"Attached picture 2, saved in the workspace as {second}:")
        self.assertEqual(sent["content"][3]["image_url"]["url"], data_url("image/webp", WEBP))

    def test_a_picture_sent_with_no_words_has_no_words_after_it(self):
        name = pictures.save("clip.gif", GIF)
        (sent,) = pictures.for_model([{"role": "user", "content": "", "pictures": [name]}])
        self.assertEqual([part["type"] for part in sent["content"]], ["text", "image_url"])
        self.assertEqual(sent["content"][1]["image_url"]["url"], data_url("image/gif", GIF))

    def test_the_saved_conversation_keeps_the_names_and_nothing_else(self):
        name = pictures.save("garden.png", PNG)
        message = {"role": "user", "content": "What plant is this?", "pictures": [name]}
        history = [message]
        pictures.for_model(history)
        self.assertEqual(history, [{"role": "user", "content": "What plant is this?", "pictures": [name]}])
        self.assertIs(history[0], message)

    def test_a_picture_that_is_gone_from_the_workspace_is_said_to_be_gone(self):
        gone, kept = pictures.save("gone.png", PNG), pictures.save("kept.png", PNG)
        (self.workspace / gone).unlink()
        (alone,) = pictures.for_model([{"role": "user", "content": "And this one?", "pictures": [gone]}])
        self.assertEqual(alone, {"role": "user", "content":
                                 f"[Attached picture 1 ({gone}) is no longer in the workspace.]\nAnd this one?"})
        (mixed,) = pictures.for_model([{"role": "user", "content": "Compare them.", "pictures": [gone, kept]}])
        self.assertEqual([part["type"] for part in mixed["content"]], ["text", "text", "image_url", "text"])
        self.assertIn("is no longer in the workspace", mixed["content"][0]["text"])
        self.assertEqual(mixed["content"][1]["text"], f"Attached picture 2, saved in the workspace as {kept}:")

    def test_a_model_that_cannot_see_is_told_where_the_picture_is(self):
        name = pictures.save("garden.png", PNG)
        (sent,) = pictures.for_model([{"role": "user", "content": "What plant is this?", "pictures": [name]}], can_see=False)
        self.assertEqual(sent, {"role": "user", "content":
                                f"[Attached picture 1 is saved in the workspace as {name}. You cannot see pictures.]\n"
                                "What plant is this?"})

    def test_a_file_swapped_for_something_else_is_never_sent_as_a_picture(self):
        name = pictures.save("garden.png", PNG)
        (self.workspace / name).write_bytes(TEXT)
        (sent,) = pictures.for_model([{"role": "user", "content": "Look.", "pictures": [name]}])
        self.assertEqual(sent["content"], f"[Attached picture 1 ({name}) is no longer in the workspace.]\nLook.")

    def test_a_picture_is_read_once_for_all_the_calls_of_a_turn(self):
        name = pictures.save("garden.png", PNG)
        history = [{"role": "user", "content": "What plant is this?", "pictures": [name]}]
        kept = {}
        first = pictures.for_model(history, cache=kept)
        (self.workspace / name).unlink()
        self.assertEqual(pictures.for_model(history, cache=kept), first)
        self.assertIsInstance(pictures.for_model(history)[0]["content"], str)   # without it, the file is looked for again


if __name__ == "__main__":
    unittest.main()
