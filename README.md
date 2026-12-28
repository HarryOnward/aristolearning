# Aristolearning

A desktop app for reading a document and asking an AI about what you select. Every question and answer is kept, as your own record of how you worked through the text.

- **Ask beside the page.** Select a passage and ask. The question stays at the edge of the page as a flag, and the answer opens beside it, with marks that lead to the page it rests on.
- **See how deep your questions went.** The question map shows whether they spread from topic to topic or went down, one under another, to the basic facts the text rests on. It offers the question that would take you one level deeper.
- **Explain it yourself.** Say in your own words what the document comes to, and see what you left out and what differs from the text.
- **Keep your notes.** Highlights and notes, typed or spoken, are gathered in a notebook you can export as PDF or Markdown. When you ask for it, your questions and their answers are written up there as one text.
- **Ask several documents together.** What the answer takes from them is marked with the document and page it comes from.

It reads PDF, web pages, EPUB, Word (.docx), Markdown, plain text and HTML.

## What you need

- A Mac with an Apple chip and macOS 13 or later, or a PC with 64-bit Windows 10 or 11.
- An account with one AI: Claude, ChatGPT, Gemini, Grok, Kimi or DeepSeek. The app works through that AI's own program on your computer, and can install it for you. What each one needs is in the [guide](docs/guide.md#what-it-needs).

## Get it

Versions for Mac and Windows are under [Releases](https://github.com/HarryOnward/aristolearning/releases). To run the app from its source, with Node 22.13 or newer:

```sh
npm install
npm run dev
```

## Your data

Your documents, questions and notes are files in a folder you choose, on your own computer. What you ask, and the text it is about, go to the AI you chose and nowhere else. Speech is recognised on your computer. The [guide](docs/guide.md) names the few other requests the app makes to the network.

## More

- [Guide](docs/guide.md): every feature in detail
- [Developing](docs/developing.md): tests, how the code is laid out, making a release

## Licence

[MIT](LICENSE). The licences of the work of others that the app carries are listed in `THIRD-PARTY-LICENCES.txt` inside it.
