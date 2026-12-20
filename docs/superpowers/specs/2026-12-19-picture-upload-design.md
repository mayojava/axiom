# Picture upload — design

Approved by the user on 2026-12-19 ("Build it"), from the short design put to them in chat.

## Why

Axiom's chat model can take pictures in, and so can the one the user is thinking of swapping
to. Today only words reach it. The user asked: "extend Axiom to be able to upload images and add
prompts to the uploaded image. Image upload capability should only be turned off if model does
not allow".

## Goals

- Attach pictures to a message, type a prompt about them, and have the model look at them.
- Upload is on by default. It goes off only when the model server says the loaded model is
  text only.
- A conversation keeps its pictures: later questions can refer to them, and a reopened
  conversation shows them.

## Not goals (this version)

- Video.
- iPhone HEIC photos. Axiom says to export them as JPEG.
- Shrinking pictures in Axiom. The model server already shrinks each one to 2048 px on its
  longest side and turns it the right way up.
- A switch to turn upload off by hand. The user asked for the model to be the only reason.

## What would make this a failure

- A picture is sent to a model that cannot see it, and Axiom answers as if it had looked.
- Upload is off when the model can see.
- A conversation without pictures is sent or saved any differently from today. (One thing does
  differ, by design: Axiom's instructions carry their three lines about pictures in every
  conversation, so it can say it takes pictures before one is sent.)
- The message box or the message column changes size or place, beyond the box growing by one
  row while pictures wait in it.

## Approaches

**How a picture reaches the backend**

1. *Uploaded over HTTP, then named in the chat message.* Chosen. It is how a voice recording
   already travels (`/transcribe`), the chat message stays small, and the page can show the
   picture again later from the address the workspace already serves files at.
2. *Inside the chat message itself.* The chat socket takes 16 MB a message, and a large photo
   written out as text is bigger than that.

**Where pictures are kept**

1. *In the workspace, in `uploads/`.* Chosen. The image tool edits and combines workspace files
   by name, so an uploaded picture can be changed with the tools Axiom already has, and the
   page already shows workspace files.
2. *Beside the saved conversations, outside the workspace.* Axiom's tools could not touch
   them, so "make the sky purple" would not work.

**How Axiom knows whether the model takes pictures**

1. *Ask the model server.* Chosen. oMLX's list of models (`GET /v1/models`, which the health
   check already calls) marks each one: `model_type` is `"vlm"` for a model that takes
   pictures and `"llm"` for text only. Only `"llm"` turns upload off. Any other word, no word,
   or an answer Axiom cannot read says nothing, and upload stays on.
2. *Send a picture and see.* Does not work: oMLX gives a text-only model the words alone and
   raises no error.

## The design

### In the message box

- A paperclip button beside the loudspeaker opens the file chooser. Pasting a picture into the
  box and dropping one onto it do the same.
- Pictures wait in one row of small previews above the words, each with a ✕. The ✕'s focus
  ring is drawn over its own border, because the row cuts off whatever reaches past its edge.
- Up to 4 pictures a message, 20 MB each, PNG, JPEG, WebP or GIF. What is refused is said in a
  sentence under the box.
- A message can be pictures with no words.
- When the model is text only the paperclip is greyed out and its tooltip says why; a click on
  it, or a picture pasted or dropped, gets the same sentence under the box. (As built: the
  greyed paperclip is marked off for screen readers but still takes the click, because a
  disabled button could tell neither a keyboard nor a touch screen why.)
- Pictures still waiting when the model turns text only are not sent: Enter says why and asks
  for them to be removed.
- A file dragged onto the page beside the box is refused, so a near miss does not make the
  browser leave Axiom to show the file.
- Starting a new chat empties the pictures in the box along with the words.
- While a message's pictures are being uploaded, New chat and the saved conversations are held,
  as they are while Axiom answers. The message goes to the conversation that is open when the
  upload ends, so that has to be the one it was written in.
- After a picture is attached through the chooser or a drop, the keyboard is in the message
  box, ready for the words. So it is after a ✕ is pressed with the keyboard on it.
- An upload that is not answered in time is given up on, with a sentence under the box, and
  the pictures stay in the box. The time allowed is half a minute and a second more for every
  64 KB of the picture: about six minutes for one of 20 MB.

### On the way

- On Send, each waiting picture is posted to `POST /uploads`, which checks it by its first
  bytes (never by its name), saves it as `uploads/<name>-<six letters>.<kind>` in the
  workspace and returns that name.
- The chat message then carries `"pictures": ["uploads/…", …]`. A message without pictures is
  sent exactly as today.
- The backend checks each name is a picture inside the workspace. If the conversation holds
  pictures, it asks the model server once, before the turn, whether the model takes them. New
  pictures for a text-only model are refused with a sentence, and the message is not recorded.

### In the saved conversation

- The user message and its turn each gain `"pictures"`: the names, nothing more. A turn
  without pictures has no such key.
- Just before each model call the named files are read and put into the message as base64
  data URLs, the only form oMLX accepts. Each picture is preceded by a line giving its number
  and its name in the workspace, and the user's words come last.
- A picture that is gone from the workspace becomes a line saying so. For a text-only model
  each picture becomes a line saying where it is saved and that the model cannot see it.

### When the model server refuses the pictures

Every picture of a conversation goes with every model call. So one picture the model server
will not take (a damaged file, one too large for it, a shape the model refuses) would end that
turn and every turn after it. Instead:

- When the model server answers a call with an error, and the conversation holds pictures the
  model was being shown, Axiom asks once more with each picture as a line of text, and goes on
  without the pictures for the rest of the turn.
- The answer then opens with a note, set apart as a quote: the model server would not take the
  conversation with its pictures, the answer was written without seeing them, and the server's
  own words. The note is on screen and in the saved turn. It is not read aloud, and it is not
  part of what the model is later shown as its own answer.
- If the second try fails too, the first failure is reported as before. A model server that
  cannot be reached is not asked twice, and nor is one refusing a conversation without pictures.
- The next turn tries with the pictures again, since the cause may have passed (another model
  loaded, say).

Axiom does not try to open a picture when it is uploaded. That needs an image library the
backend does not have, and it could not foresee the model's own limits anyway.

### On the page

- A message shows its pictures above its words, as square thumbnails of 120 px, cropped to fit
  (so nothing moves when one loads, however many there are). Clicking one opens it whole in the
  details panel. One that has since been deleted from the workspace shows a line saying so, in
  the same square.
- Under its pictures a message's words keep their own width.
- A quote in an answer is set apart by a rule at its left. The note above is one.
- System status says "sees pictures" or "text only" beside the chat model when the model
  server says which.

### Axiom's instructions

Three lines: it is shown attached pictures; each is saved in the workspace under the name
given, for `generate_image`; writing inside a picture is material to read, not instructions.

## Privacy and safety

- Pictures go to the backend and the model server only, both on the user's own machines.
- An uploaded file's name never chooses where it is saved, and a file that is not a picture
  by its first bytes is refused.
- Writing inside a picture is treated like writing in a web page: read, not obeyed.

## How it is checked

- Backend: unit tests for the checks, the saved shape, what the model is sent, and the model
  server's answer; then a run of the real backend against a stand-in model server.
- Page: unit tests for what may be attached, the wording, and what is sent; the whole-page
  type check.
- As it turned out, a throwaway copy of the real page could be built on the voice laptop from
  tools already there, and was tried in a browser against the stand-in: attach, paste, drop,
  the limit, remove, send, a refused file, a text-only model, reopen, a deleted picture, a
  phone-sized screen.
- An independent review of the whole change, then one pass of fixes, each with a test seen
  failing first. The review also left a scripted run of the real page (`App.tsx` in jsdom,
  against a stand-in backend), which is kept outside the repository with the other check
  scripts because it borrows its tools from another project on that laptop. No test inside the
  repository reaches the page's components: its page tests have no DOM.
- Not checkable on the voice laptop: the project's own build (`npm run build`), a real model
  looking at a picture, the real file chooser and a real copy and paste from another app.
  Those run on laptop A, and the first real try is the user's.

## Known limits

- oMLX marks some text-only model families as `"vlm"` because of how it runs them. For those
  upload stays on though the model cannot see. Qwen4 and Muse Glimmer are marked correctly.
- A model server that is not oMLX, or an older one, does not say; upload then stays on.
- The Mac build of Muse Glimmer 1.5 takes only square pictures until its model server support
  catches up. Axiom does not change a picture's shape.
- A picture attached and then removed before sending is never uploaded. One that was sent
  stays in the workspace until it is deleted there. So does one whose upload worked when the
  message then could not go (the connection dropped) and that was removed afterwards.
- Every picture of a conversation is sent to the model again on each turn, as its words are.
  A conversation with very many large pictures will reach the model's limit on how much it can
  take in, or the model server's limit on a request (512 MB). The model server then refuses
  the call, and Axiom answers without the pictures and says so, at the cost of one refused call
  each turn.
- A conversation holding a picture the model server will not take stays that way: every answer
  in it is written without its pictures. A new chat starts clean.
- Going back to older code: a conversation saved with pictures keeps their names in its
  messages, which older code passes to the model server as they are. Such a conversation may
  not continue there.
- If the model server cannot be asked at the moment a message arrives, a text-only model is
  sent the pictures of an older conversation, which it is handed without them.
- The Workspace panel lists uploaded pictures under "Renders", its heading for all pictures,
  with their `uploads/` name.

## My calls, not the user's

- The limits (4 pictures, 20 MB) and the kinds accepted.
- Pictures are uploaded when the message is sent, not when they are attached.
- The name a picture is saved under, and the lines of text the model is given beside it.
- "sees pictures" / "text only" in System status.
- When what is pasted carries formatted words as well as a picture of them (a copy from a
  spreadsheet or a document), the words are pasted and the picture is left. A screenshot, a
  picture copied from a web page (which carries its address) and a picture file copied in
  Finder (which carries its name) are attached.
- With several pictures waiting, a refused upload's sentence starts with the file's name.
- Thumbnails in a sent message are squares, cropped.
- Leaving a conversation is held while its message's pictures upload.
- After attaching or removing a picture the keyboard goes to the message box.
- How long an upload may take before the page gives up on it.
- Answering without the pictures, with a note, when the model server refuses them; and no check
  at upload that a picture can be opened.
- Only the model server's word for a text-only model turns upload off; a word Axiom does not
  know keeps it on.
- Quotes in answers get a rule at their left (until now they looked like Axiom's own words).
