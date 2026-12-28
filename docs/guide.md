# Guide to Aristolearning

Everything the app does, in detail. The [README](../README.md) says what it is in short.

## What it needs

- A Mac with an Apple chip and macOS 13 or later, or a PC with 64-bit Windows 10 or 11. On an Intel Mac there is nothing for speech recognition to run on, so no app is made for one.
- One AI, reached through its own program on your computer, installed and signed in. The app asks which as it opens, asks again where a question has none to answer it, and the lower left corner of the library changes it:
  - Claude, through [Claude Code](https://claude.com/claude-code) (checked with 2.1.282).
  - ChatGPT, through [Codex](https://developers.openai.com/codex/cli), or the copy inside the ChatGPT app for the Mac. Checked with the copy in the ChatGPT app. It gives an answer whole, not piece by piece.
  - Gemini, through [Antigravity's `agy`](https://antigravity.google/docs/cli) (checked with 1.5.27). It keeps its own history of what it is asked, as `agy conversations` shows.
  - Grok, through xAI's [`grok`](https://docs.x.ai/build/overview); and Kimi, through [Kimi Code's `kimi`](https://moonshotai.github.io/kimi-code/en/guides/getting-started). Their desktop apps do not bring these programs. Kimi's has to be 2.11.0 or later; the app says so of an older one and offers the newest. Grok answers (2.0.25, on a Mac and on Windows). Kimi has two sites, kimi.com and kimi.ai, whose accounts are separate; the card asks which one yours is with. It needs a plan that includes Kimi Code: at kimi.com that is Plus or above, not Go, the cheapest (24 December 2026). Without one Kimi's servers refuse, and no more than that has been seen of them; answers have been checked with its program (2.11.0, on a Mac) against a stand-in for those servers (24 December 2026).
  - DeepSeek, through [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), its desktop app or its `dsh`: a developer preview, whose makers announce that it will still change. It cannot say whether anybody is signed in until it is asked something. Checked with 0.3.0-rc.5, on a Mac and on Windows. It gives an answer whole, not piece by piece. Its sending of a record of each exchange to its makers is turned off for what this app asks.

  Grok, Kimi and DeepSeek keep a history of their own, on your computer, of what they are asked.

  Claude, ChatGPT, Gemini and Grok list the models your account may use, and the same card lets you pick one. Until you do, the program uses the one it is set to, which is named beside "Default" where it says so. A model that is no longer offered is said to be gone, and the default answers.

  Where a program is missing, "Install" on that card has it installed: it says which program, from where and about how much is fetched, and then runs its maker's own line in a window of the system's, where you see what is done. Nothing is fetched before that. DeepSeek's comes with its app, to which the card leads.

  The app runs the program with your own account. What you ask, and the text of the document you ask about, go to the AI you chose and nowhere else. Claude opens the document's text itself and can open nothing outside its folder. The others are given the text with the question and may open nothing; of a document too long for that, they get the pages round the passage, and are told which.

## Use

Download the app and open it, or run it from its source (see [Developing](developing.md)). The first time it opens, the app asks where your reading is to be kept: in a folder it makes in your Documents, or in any other you choose. Pressing the AI's name in the lower left corner of the library shows that folder, and lets you use another; what is in the old one stays there.

Add a file or a web page, select a passage and ask. Enter sends, Shift+Enter starts a new line. "AA" over the pages makes them smaller or larger, as Cmd and Ctrl with - and + do. The size is kept: one for all that the app has set in pages itself, such as web pages and books, and another for PDFs.

"Add file" takes a PDF, an EPUB book, a Word file (.docx), Markdown, plain text or a saved HTML page; files can also be dropped on the library, several at once. "Add link" takes the address of an article or of a file, such as a paper's PDF; so does pasting an address on the library, or dragging a link out of a browser. See "Web pages and other formats" below.

A document is named by its own title. For a PDF that is the one stored in the file when the first page bears it out, otherwise the largest print on the first page, otherwise the file's name. The name of the file it came from, or the site, is kept and shown under it. A document added before the app named documents is given its own title the next time the library is listed. "Rename" on a document's row changes the name, and a name you gave is never replaced; the document's folder keeps the name it was given. The find box narrows the library to the documents in which every word typed is found, in the title or anywhere in the text, and shows where in the text.

"Delete", beside "Rename", moves a document to the Trash with its questions, highlights and notes, once you have confirmed it; from there you can put it back. A collection it is in stays, with its answers, and lists it as no longer in the library.

## Questions at the edge of the page

An open document is the page, and your questions are flags at its edge. A question about a passage sits beside that passage, which is marked in pale yellow with a line under it; one about nothing in particular sits where you were reading when you asked it. Folded, a question is one line. Click its flag, or the passage itself, to read the answer and ask a follow-up; one is open at a time, and Escape or the cross on it folds it. Pointing at a flag lights its passage. "Ask a question" begins a new one, as does A with a passage selected.

The page is in the middle of the window. It moves over when a question or the notebook is opened beside it, and back when that is closed. The grip at the page's edge gives what is open there more or less room: drag it, or double-click it for the usual width. The width is remembered.

A document opens where you left it, and a question you had begun to type and not sent is still in its box. Opening it from a citation goes to the cited page instead, and your own place is kept unless you read on from there.

The pages do not move while an answer arrives: it is read from its first line while the rest comes in below. In a window too narrow for the page and its margin, a folded question shows its number alone and an open one lies over the page, above or below its passage where there is room for that.

Each document gets its own folder in the library:

| File | What it is |
| --- | --- |
| `source.pdf` | the pages you read: a copy of the PDF, or the pages the app set |
| `original.…` | for anything but a PDF: the file itself, or the article as it was taken from the web |
| `record.json` | the questions and answers; the app's record |
| `record.md` | the same as plain Markdown, rewritten on every change and never read back |
| `text.txt`, `pages.json` | the document's text, page by page, which is what the AI is given |

## Folders

Documents that belong together can be put in a folder, one level deep. "New folder", beside the find box, makes one: type its name in the row that opens at the top of the folders and press "Create". Drag a document's row onto a folder to put it there, or press "Move" at the end of its row and choose one of your folders or, for a document that is in a folder, "Library", which takes it out of its folder. To move several at once, press "Select" beside the find box, tick them, and press "Move"; "Cancel", where "Select" was, leaves the ticking. A folder you made stays until you remove it, also when nothing is in it. On a folder's row, "Rename" and "Merge" change it, and "Remove" takes the folder away and leaves its documents in the library.

The library opens on what you read last and on its folders, each with a small shelf in its colour, its name and its books side by side, with the documents that are in no folder under them; a book you have asked about has its yellow flag. A document is in one folder at most. Press a folder to see its documents, to find within it, or to ask them all together, which makes a collection of them. Once the library holds 15 documents and some of them are in folders, "All documents" is the whole list, the newest first. The find box also finds folders by name.

Once the library holds 15 documents, it offers to let the AI sort them into folders. Nothing is sent before you agree. The AI that answers your questions is then given the title and the first lines (at most 400 characters) of each document that is in no folder, a hundred documents to a request, and of each one you add later. With Claude Code this goes to Opus: 203 documents took about 50 seconds.

The AI only places documents that are in no folder, and never moves one that is. What you did by hand it leaves as it is: it puts nothing into a folder you made, does not rename or divide one, and does not place again a document you took out of its folder. A document it does not place stays among the documents. When a folder the AI made has grown wide, "Split", over its documents, has the AI divide it; that happens only when you press it. "Stop AI sorting", beside the folders' heading (or the documents', when no folder is in sight), sends no more documents to the AI and puts the folders it made away, while yours stay; "Let the AI sort" brings them back.

How well it sorts was tried on 203 well-known titles of sixteen kinds, by title alone: 20 folders, with 93% of the titles among others of their own kind.

The books of a folder have one colour, in three shades, given to the folder when it is made: the one that the fewest folders have. Press a document's book to change its colour: the twelve there are come up in a ring round it, one that is pointed at is tried on the book in the middle, and one press chooses it. A press anywhere else, or of the book again, puts the ring away and changes nothing. A colour chosen changes this book alone, until "Same as its folder", under the ring, is pressed. A folder has a small book at the end of its row, seen when the row is pointed at; its ring changes the folder's colour, and with it every book in the folder that was not given a colour of its own. A folder always has one colour, and the shelf at the start of its row has it. A document in no folder has a colour of its own, always the same.

Folders and their colours are kept in the library's folder, in `topics.json` (folders were first called topics); the colour chosen for one book is in that document's `record.json`. When you last opened a document is kept on this computer only.

## The question map

"Question map", beside "Read" over an open document, draws what you have asked of it as a chart of a coast. The document is the shore on the left, its sections in order. Depth runs to the right, in four levels:

1. What the text says
2. How it works
3. Why it must be so
4. Basic facts: definitions, or results that need no further reason

A question is a flag beside the section it began at, at the level its answer goes to, on a line from the question whose answer it asks about. So a line that goes to the right is one you followed towards the basic facts, and a second question about the same answer forks off beneath. A follow-up that only asks for the same answer again, simpler or with an example, has no flag of its own and is read with the question it belongs to. The sections are the ones the file lists, or are found from its headings; where there are neither, the pages are named. Click a section's name to fold its questions to their flags, or, where you have asked nothing, to read it.

Click a flag to read its answer beside the map; press the yellow passage above it to go to its place on the page. A dashed flag then shows the question that would take that line one level deeper, and one press asks it. With nothing open, the latest few of these are listed beside the map. Under the answer, always in sight, is one field to type or speak in: a question about the answer, or the answer in your own words. "Ask a question" begins a new one there without leaving the map.

Choose "In your own words" to say what an answer came to. "Compare" keeps what you said and shows the two to four points the answer rests on. A few seconds later the AI says in one sentence what you have the wrong way round, or that you gave no reason; if neither, that your words agree with the answer, and what the document says for or against a step you added yourself. There is no mark. The flag gets its tick once your words do not contradict the answer or leave out its reason. "Short answers", over the map, shows what each answer came to in place of the question: your own words, on yellow, where there are any, and otherwise the AI's one sentence. Where two answers turn on the same idea in different parts of the document, each leads to the other.

Where a question belongs, what its answer rests on and which answers share an idea are the AI's judgement, made in a small request of its own after each answer: the questions, the openings of their answers and the document's title are sent, not the document and not what you said in your own words. Those are sent when you press "Compare", in a request of their own with the question, its answer and what the answer rests on (about three seconds with Claude Code, also on Opus). With Claude Code it goes to Opus and takes about eight seconds. An AI can misjudge: "Change its place on the map" puts a question at another level or under another question, and what you decide is never changed by the AI. The box there switches the placing off, and "Place them" then does it when you ask. If its reply makes no sense the question stays off the map, and the map says so. Nothing is placed by guesswork.

Places, your own words and the sentence about them are kept in the document's record and written into `record.md`.

A collection has a map of its own questions, beside "List", by the same rules. An answer that sets side by side what the documents say is at the first level; one that gives the reason they agree or differ goes deeper. For placing them, the titles of the documents are sent too. The marks in an answer open the page they name, and "Collection" brings you back to the same question on the map.

## Web pages and other formats

Whatever has no pages of its own is set in pages once, when it is added, at a size that suits reading beside your questions. From then on it is like any PDF: passages can be selected, highlighted, asked about and cited by page. The pages do not change afterwards, so a question stays beside its passage. Where a picture does not fit on what is left of a page, it is made a little smaller, or the text after it is set before it, rather than leaving the page half empty.

A web page is opened in a hidden window, out of reach of the app and your library, and only the article is kept, with its pictures; menus and adverts are left out. It is a copy from the moment you added it. The app goes there as a visitor who is not signed in, so a page behind a sign-in or a paywall gives little or nothing, and some sites turn it away. Adding a file makes no request to the network: pictures that a Markdown or HTML file names on the web are replaced by their descriptions, and those in its own folder are used.

What is lost: a book's or a page's own typefaces and layout, equations written with Word's equation editor, sound and video, and links within a document. Books protected by a shop cannot be opened, nor can the old Word format (.doc).

## Voice input

The microphone button beside the question box records what you say and puts the words in the box; you read them over and send them yourself. Recognition runs on this computer and your voice is not sent anywhere. It is told the names and terms of the document or collection you have open, so that these come out as the document writes them. The speech model (Whisper large-v3-turbo) comes with the app. If it is missing, the app offers to download it (1.1 GB, from huggingface.co); that download, made only when you ask for it, the web addresses you add, the day's painting (see below, where it can be switched off) and the look for a newer version are the only requests the app itself makes to the network. The language is heard from each recording, so Chinese and English need no switching; Chinese is written in simplified characters unless the system asks for traditional. While in use, recognition takes about 3 to 4 GB of memory, given back after five minutes without use.

## Suggested questions

When a document is new to you, "Suggest questions", beside the first page, has the AI read it and choose the three to five questions whose answers carry its core: the part someone must have understood to explain the document correctly. The one that carries most comes first. Reading those answers is not reading the document, but it tells you what it says and which parts are worth your time. This happens only when you ask for it, once per document: the questions are kept in the document's record and not made again.

A suggestion is only an offer. Nothing is asked until you choose one; one press then asks it, about the passage you have selected if there is one. It is marked "Suggested by the app" in its answer and in `record.md`, so the record still shows which questions were your own. Suggestions you have not used wait under one line wherever you begin a question.

They are written in Chinese when the last question you asked, here or anywhere else, was in Chinese; otherwise in the language of your questions on this document or, before the first, in the document's own. There are none for a PDF with no text.

## Collections: asking several documents together

A collection is a set of documents from your library that you ask about together. In the library, "Select", beside the find box, lets you tick two or more documents, or a whole folder with one tick; "Ask these together" makes the collection and opens it, or opens the collection you already have of just those documents. It is named after its first document, and can be renamed. More documents can be added later, and a document can be taken out; the documents themselves are never changed or copied.

A question asked in a collection is put to all its documents. The AI may read those documents and no other part of your library. (With Claude and a collection of well over a hundred documents it is shown the library's folder instead, since Windows takes no command long enough to name each of them; it is still asked to read only the collection's.) After each statement the answer marks where it comes from, as the document's number and a page, for example "2, p. 5". The mark opens that document at that page; "Collection" brings you back. What the AI adds from its own knowledge carries no mark, and it is told to say so.

A collection keeps its own record of questions, apart from the records of its documents, in the library's `collections` folder as `record.json` and `record.md`. A document keeps its number in a collection for good, so earlier answers still lead to the right place after a document is taken out.

An answer takes longer than for one document, since several are read. A PDF with no text cannot be read by the AI and is listed as such. The AI is asked to keep to what the answer turns on, and to name what it left out so that you can ask.

"Suggest questions" and the question map work in a collection as they do in a document. The suggested questions take the documents together, and are dropped when you add or remove a document, since they were about the ones before.

"Delete" moves a collection, with its questions, to the Trash, from where you can put it back. Its documents stay in the library, with their own questions and notes.

## Highlights and your own notes

Select a passage and a small bar appears at it. "Ask" begins a question about it (or press A). "Note" marks it and opens a place to write your own words on it (or press N). "Highlight" marks it in the colour you used last (or press H); a coloured dot marks it in that colour, of five. Yellow is not among them, since it marks the passages you have asked about; highlights made in yellow before that keep it.

Click a highlight to open it. There you read or change your note, typed or spoken (the microphone button writes what you say into the note for you to read over), change the highlight's colour, ask about the passage, or remove the highlight. "Save" keeps the note and closes it; so do Enter and Escape, and so does going on to something else. Shift with Enter starts a new line. A highlight you remove, with your note on it, can be put back: choose "Undo", shown for ten seconds, or press Cmd+Z at any time while the document is open. A highlight you have written on carries a small dot at its end. Notes are plain text, with no markup to learn, and none of it is sent to the AI.

"Notebook" lays a sheet over the margin. It begins with a note on the document as a whole and then follows the document: under each of its section headings are your questions and highlights as they lie in the text, each highlight in its colour. What you asked about an answer is set in under that answer. "Questions" and "Highlights", at the top, show either alone, in the same order. The flags stay at the page's edge meanwhile, as their numbers. A question there opens at its place on the page, a passage takes you to it, a heading to its section, and Escape or the cross closes the sheet. The arrows beside the cross give the notebook the whole window, for reading back what you have; they, Escape, or going to a passage put it beside the page again.

"Wrap-up", beside them, holds one connected text made from your questions about the document and the answers you were given, and from nothing else. "Generate" has your AI write it, a paragraph after the other; "Cancel" calls it off and brings back the text there was. You can leave the document meanwhile: the writing goes on. The numbers after its sentences are those of the questions they rest on, and a press on one goes to that question. The text does not change by itself: it says how many questions were asked since, and "Refresh" has it written anew from all of them. It is about as long as the answers together, so with many questions it takes a few minutes. "Copy as Markdown" carries it, and so does "Everything" under "Export".

The notebook opens to be read: nothing in it changes under the pointer. "Add note" opens a place to write at the part of the document you are reading: type or speak, in as many lines as you like, then choose "Save". The note stands there, among your highlights. With "Tidy with AI" ticked, a note of more than a line or two is then set out by your AI (paragraphs, a list, punctuation, a misheard word), your words otherwise as they were; "Show as I wrote it" puts back exactly what you wrote. Choose "Edit" to change what is there, and "Done" to read again; you stay at the line you were at. While you edit you can change or remove your notes, and add one under a question or on a highlight. What the AI wrote in short can be changed too, and so can the wording of a question, for the notebook, the map and the flags. Empty either and the AI's wording is there again. The question as you asked it and the whole answer are kept as they were, and so are the author's words in a highlight. A change is saved when you leave the field or press Escape.

"Copy as Markdown" puts the notebook on the clipboard as it stands there: the questions with their answers in short, the highlights and all you wrote. "Export", beside it, saves a file of its own, as a PDF to read or print or as Markdown for another program. "Everything" holds your notes and highlights and every question with its whole answer, in the notebook's order; it also holds what you said in your own words, on the map and in "Explain". "Summary" holds each question with its answer in a sentence, your own words for it where there are any, and the passages you wrote on. Exporting asks nothing of the AI: an answer that was never put in short is given by its first sentence. A collection is exported in the same way, from its own page. Highlights and notes are kept in the document's record and written into `record.md` with the questions.

Three limits: the colours are not named or given meanings by the app, and in Markdown they are named after a passage, where a document has more than one; in a document whose section headings the app cannot find, the notebook is one list, and a page with two columns is listed down the page, not column by column; and a passage can be selected with the mouse or trackpad only, not with the keys alone.

"Text size" in the bar makes the pages larger or smaller. It also offers warm paper instead of white, and answers in a serif instead of a sans serif letter; both hold for every document until you change them. "Whole app" makes everything larger, the bar, the menus and the library with it; in the library, Command (or Ctrl) with + and − does the same.

## Explaining it yourself

"Explain", beside "Question map" over an open document, closes the pages and asks you to explain the core of the document in your own words, one of its core questions at a time (the ones "Suggest questions" finds; they are found first if that has not been done). Press "Speak" to do it aloud or "Type" to write; you can change over at any time.

The AI is a listener here, not a teacher. It is given what you say but not the document, and never explains or corrects. When something you said is left without its reason it asks one short question, at most three times for each of the core questions. When you explain aloud, it asks after a pause, in writing, and drops its question if you go on speaking. The app itself says nothing aloud.

When you go on to the next question or finish, what you said is compared with the document. There is no mark. You see what you can explain, and what to go back to:

- something you said that differs from the document: your words beside the passage, with "Open page" to see it there;
- something missing, with a question that leads to it. Press the question to ask it, beside the passage where the answer is found; from there it goes on in the question map like any other.

The app checks what the AI gives as your words and as the document's: a difference is shown only when both are really there. Whether the two disagree is the AI's judgement. Your words are kept as you say them, also when you leave halfway, in "In your own words" in `record.md`; "Explain again" begins a new go and keeps the old one. A document without text that can be read cannot be explained this way, and neither, so far, can a collection.

## Your own pictures in the background

The library lies on a mosaic in the colours of a painting, another one every day; press and hold it to see the painting itself, down to the brushwork, with a trace of the mosaic in it. The crossed arrows beside its name go to another; the three dots hold the rest. The paintings are from what the Metropolitan Museum of Art and the Cleveland Museum of Art give away for any use. Their pictures come with the app: nothing is fetched for them, and they are there without a network.

The four squares beside the crossed arrows open all the pictures on one card: your own, where you have added any, then the paintings. A press on one shows it large, with its name, which leads to its museum's page, and who painted it; "Use as background" there keeps it on the ground from then on, whatever the day. "A new painting every day", at the top of the card, goes back to a painting for each day.

"Add your own pictures", behind the three dots and as the first place on that card, adds pictures of your own (JPEG, PNG, WebP, AVIF, GIF and BMP; on a Mac also HEIC, as an iPhone takes them). The first one added is on the ground at once and stays there. "Remove", in both places while one of yours is shown, takes it out again. The app keeps a copy of each, at most 2560 pixels long, in its own folder on this computer; your files are not changed, and your pictures are not sent anywhere.

## Background sound

The note in the lower left corner opens a mixer: rain, a stream, the sea, wind, a fire, birds, crickets and soft noise, with a guitar, a piano and a cello, or Bach played on a piano. Drag a strip to turn a sound up; the small slider beside it changes what it is like, from drizzle to downpour or from a nylon guitar to an electric one. **Shift** goes to another key, or to another piece. **Save** keeps what you have made; press a mix and a cross appears on it, which removes it for good; press anything else and the cross goes. **Reset** turns every sound off and makes it as it was at first; your mixes stay. **Stop after** ends it by itself.

It goes on from screen to screen. It is silent while the microphone is listening. Next time it is as you left it, and waits for you to press Play.

The sounds and the instruments are worked out by the app, not recorded, except the rain, and nothing is fetched. The rain is a recording, ["Rain_Loop.wav"](https://freesound.org/people/Snoopy20111/sounds/399072/) by Snoopy20111 on Freesound. The recordings of Bach are by Kimiko Ishizaka: the [Open Goldberg Variations](https://opengoldbergvariations.org/) and the [Open Well-Tempered Clavier](https://welltemperedclavier.org/). Both have given up all rights in their recordings (CC0).

## Your reading

The small squares in the library's lower left corner, beside the note, open a card that tells what you have read. It shows half a year of days, week after week from the left and each week from its Monday down. A day is the deeper the more you read on it, in a colour of the painting the library lies on; point at one for its date and how much it was. Under the days the card says about how much it all comes to, the well-known book that is as long, and how many documents you read and questions you asked. Escape, a press anywhere else, or the button again puts it away.

A page counts as read once it has been before you for six seconds in all on a day, half of it or as much of it as fills half the window; one that you only passed does not. In the sum a page counts once, however often you come back to it; on the days, on each day you read it. What is counted is the page's text: its words, and for Chinese and Japanese its characters. Counting begins with the version that has this card. Of the days before, those on which you asked a question or made a note are shown in the lightest colour, and until there is half a year to show the card begins at the week you started in.

**Save as a picture** saves the card as a PNG, on a piece of the mosaic, with the app's name on it and none of your documents'. The days and pages read are kept in `reading.json` in the library's folder; nothing is sent anywhere.

Words are likened to works known the world over, by the length of their English text, and characters to works written in Chinese. The lengths are published figures, rounded: none was counted for this app, and texts and translations differ by a few in a hundred. What was found for each work, and where, is beside it in `src/shared/readings.ts`.
