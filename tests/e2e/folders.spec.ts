import { expect, test, type Locator } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { launch, ringCutBy, standing, stock, tempDir, unmoved } from "./helpers";

/** Four documents: too few for the app to offer an AI's sorting. */
const TITLES = ["Walls", "Gates", "Towers", "Bridges"];

test("folders by hand, with no AI's help: a folder made by its name, a document dragged into it, another moved there, opened and asked together", async () => {
  const library = await stock(TITLES);
  const user = await tempDir("reading-user-");
  const app = await launch(user, { READING_APP_LIBRARY: library });
  try {
    const win = await app.firstWindow();
    const titles = () => win.getByRole("list", { name: "Documents" }).locator(".title");
    const top = () => win.getByRole("heading", { level: 1 });
    const kept = async () => JSON.parse(await readFile(join(library, "topics.json"), "utf8"));
    await expect(titles()).toHaveText(TITLES);
    await expect(win.getByRole("heading", { name: "Folders" })).toHaveCount(0);
    // The top right only adds. A folder is made beside the find box, and with no folder a document's row does not offer to move it.
    await expect(win.locator(".library header .tools button")).toHaveText(["Add link", "Add file"]);
    await expect(win.locator(".find button")).toHaveText(["New folder", "SelectCancel"]);
    await win.locator(".docs .row", { hasText: "Walls" }).hover();
    await expect(win.locator(".docs .row", { hasText: "Walls" }).locator(".doings button")).toHaveText(["Rename", "Delete"]);

    // New folder asks its name in the first row of the folders. The find box and the title's line are where they were.
    const before = await standing(win);
    await win.getByRole("button", { name: "New folder" }).click();
    const naming = win.getByRole("group", { name: "New folder" });
    const name = naming.getByRole("textbox", { name: "Name of the new folder" });
    await expect(name).toBeFocused();
    await expect(win.getByRole("list", { name: "Folders" }).getByRole("listitem")).toHaveCount(1);
    await unmoved(win, before, "while a folder is named");
    await name.fill("Friday");
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-naming.png` });
    await name.press("Enter");

    // The folder is the reader's own, with nothing in it. No AI was asked, and nothing was said of an AI's sorting.
    const folder = win.getByRole("button", { name: /^Friday, / });
    await expect(folder).toHaveAccessibleName("Friday, No documents");
    await expect(folder).toBeFocused();
    // Its row begins as a document's does: a small shelf where the book stands, and its name where the title does.
    const begins = (): Promise<{ shelf: number; book: number; name: number; title: number; above: number }> =>
      win.evaluate(`(() => {
        const left = (of) => Math.round(of.getBoundingClientRect().left * 10) / 10;
        const middle = (of) => of.getBoundingClientRect().top + of.getBoundingClientRect().height / 2;
        const folder = document.querySelector(".topics .topic");
        const doc = document.querySelector("[aria-label=Documents] .row");
        // The words of the name, without the shelf before them.
        const said = document.createRange();
        said.selectNodeContents([...folder.querySelector(".name").childNodes].find((n) => n.nodeType === Node.TEXT_NODE));
        return { shelf: left(folder.querySelector(".shelf")), book: left(doc.querySelector(".book")), name: left(said), title: left(doc.querySelector(".title")), above: middle(folder.querySelector(".name")) - middle(folder.querySelector(".shelf")) };
      })()`);
    let at = await begins();
    expect([at.shelf, at.name]).toEqual([at.book, at.title]);
    // The shelf stands in the middle of the name's line, whatever height a line has.
    expect(Math.abs(at.above)).toBeLessThan(0.1);
    // The shelf is 22 wide and 24 high, with three books on it.
    expect(await win.locator(".topics .topic .shelf").evaluate((shelf) => [shelf.getBoundingClientRect().width, shelf.getBoundingClientRect().height, shelf.children.length])).toEqual([22, 24, 3]);
    await expect(titles()).toHaveText(TITLES);
    await unmoved(win, before, "once the folder is made");
    expect(await kept()).toMatchObject({ topics: [{ name: "Friday", hand: true }], docs: {} });
    expect(JSON.parse(await readFile(join(user, "settings.json"), "utf8")).sortTopics).toBeUndefined();
    await expect(win.getByRole("button", { name: "Let the AI sort" })).toHaveCount(0);

    // A document's row is dragged onto the folder with the mouse: the folder says that it takes it, and has it once it is let go.
    const row = (title: string) => win.locator(".docs .row", { hasText: title });
    const middle = async (of: Locator) => {
      const box = (await of.boundingBox())!;
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    };
    const target = win.locator(".topics .row", { hasText: "Friday" });
    const [fromX, fromY] = await middle(row("Gates").locator(".title"));
    const [toX, toY] = await middle(target);
    await win.mouse.move(fromX, fromY);
    await win.mouse.down();
    await win.mouse.move(fromX + 12, fromY + 6, { steps: 3 });
    await win.mouse.move(toX, toY, { steps: 8 });
    await expect(target).toHaveAttribute("data-over", "");
    await expect(row("Gates")).toHaveAttribute("data-carried", "");
    // What is left of it in the list is pale, and offers nothing to do while it is carried, though the pointer was last seen on it.
    await expect(row("Gates").locator(".doings")).toHaveCSS("opacity", "0");
    await expect(row("Gates")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    // A document on its way to a folder is no file for the library to add.
    await expect(win.locator(".drop-veil")).toHaveCount(0);
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-dragging.png` });
    await win.mouse.up();
    await expect(folder).toHaveAccessibleName("Friday, 1 document");
    await expect(titles()).toHaveText(["Walls", "Towers", "Bridges"]);
    await expect(win.locator("[data-over], [data-carried]")).toHaveCount(0);
    expect(Object.keys((await kept()).docs)).toEqual(["20261222-100012"]);

    // Select moves nothing: the find box, the title's line and the lists are where they were. While documents are ticked the button says Cancel.
    await win.getByRole("button", { name: "Select" }).click();
    const tools = win.getByRole("group", { name: "Select" });
    await expect(tools).toContainText("0 chosen");
    await expect(win.locator(".find .sel")).toHaveAccessibleName("Cancel");
    await unmoved(win, before, "once Select is pressed");
    await win.getByRole("checkbox", { name: "Bridges" }).check();
    await expect(tools).toContainText("1 chosen");
    await tools.getByRole("button", { name: "Move" }).click();
    // Only folders there are: none is made by moving.
    const where = win.getByRole("group", { name: "Move" });
    await expect(where.getByRole("combobox", { name: "Folder" }).locator("option")).toHaveText(["Choose a folder", "Friday"]);
    await expect(where.getByRole("textbox")).toHaveCount(0);
    await unmoved(win, before, "asked where they are to go");
    await where.getByRole("combobox", { name: "Folder" }).selectOption({ label: "Friday" });
    await where.getByRole("button", { name: "Move" }).click();
    await expect(folder).toHaveAccessibleName("Friday, 2 documents");
    await expect(win.getByRole("checkbox")).toHaveCount(0);
    await expect(titles()).toHaveText(["Walls", "Towers"]);
    await unmoved(win, before, "once Select is left");
    expect(Object.keys((await kept()).docs).sort()).toEqual(["20261222-100010", "20261222-100012"]);
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-folder.png` });

    // A folder has one colour. Its ring offers the twelve there are and nothing else; the one chosen is the shelf's, in its three shades, and each of its books has one of those.
    await target.hover();
    await win.getByRole("button", { name: "Colour of Friday" }).click();
    const ring = win.getByRole("group", { name: "Colour of Friday" });
    await expect(ring.getByRole("button")).toHaveCount(12);
    await ring.getByRole("button", { name: "Plum" }).click();
    const seen = (books: string, what: string): Promise<string[]> => win.evaluate(`[...document.querySelectorAll(".topics .topic ${books}")].map((book) => ${what})`);
    const shelved = async () => {
      const [onShelf, inRow] = [await seen(".shelf i", "getComputedStyle(book).backgroundColor"), await seen(".run i", "getComputedStyle(book).backgroundColor")];
      return { shelf: await seen(".shelf i", "book.className"), shades: new Set(onShelf).size, row: inRow.length, notOnShelf: inRow.filter((colour) => !onShelf.includes(colour)) };
    };
    await expect.poll(shelved).toEqual({ shelf: ["cover-6", "cover-6 lift-2", "cover-6 lift-1"], shades: 3, row: 2, notOnShelf: [] });
    expect((await kept()).topics[0].cover).toBe(6);

    // Cancel, which stands where Select did, leaves the ticking; then it says Select again, and has the keyboard.
    await win.getByRole("button", { name: "Select" }).click();
    await win.getByRole("checkbox", { name: "Walls" }).check();
    await win.locator(".find").getByRole("button", { name: "Cancel" }).click();
    await expect(win.getByRole("checkbox")).toHaveCount(0);
    await expect(win.locator(".find .sel")).toHaveAccessibleName("Select");
    await expect(win.locator(".find .sel")).toBeFocused();
    await unmoved(win, before, "once Cancel is pressed");

    // One document at a time, from its own row: only the folder is offered, and a press elsewhere puts the question away.
    await row("Walls").hover();
    await win.getByRole("button", { name: "Move Walls" }).click();
    const asked = win.getByRole("group", { name: "Move Walls" });
    await expect(asked.getByRole("combobox", { name: "Folder" }).locator("option")).toHaveText(["Choose a folder", "Friday"]);
    await win.getByRole("heading", { name: "Documents" }).click();
    await expect(asked).toHaveCount(0);
    await expect(titles()).toHaveText(["Walls", "Towers"]);

    // Opened, the folder is asked as one: a collection under its name.
    await win.getByRole("button", { name: "Friday, 2 documents" }).click();
    await expect(top()).toContainText("Friday");
    await expect(titles()).toHaveText(["Gates", "Bridges"]);
    // The way back to the library is reached by the keyboard, with its ring whole, also while documents are ticked and the title keeps to one line.
    const toWayBack = async () => {
      for (let i = 0; i < 6 && !(await win.evaluate(`document.activeElement?.matches(".library h1 .up")`)); i++) await win.keyboard.press("Shift+Tab");
      await expect(win.getByRole("button", { name: "Library" })).toBeFocused();
    };
    await win.getByRole("searchbox", { name: "Find" }).focus();
    await toWayBack();
    expect(await ringCutBy(win, ".library h1 .up"), "in an open folder").toEqual([]);
    // No folder is made inside a folder.
    await expect(win.getByRole("button", { name: "New folder" })).toHaveCount(0);
    await win.getByRole("button", { name: "Select" }).click();
    await expect(win.getByRole("checkbox")).toHaveCount(2);
    await toWayBack();
    expect(await ringCutBy(win, ".library h1 .up"), "while documents are ticked").toEqual([]);
    await win.locator(".find").getByRole("button", { name: "Cancel" }).click();
    await expect(win.getByRole("checkbox")).toHaveCount(0);
    await win.getByRole("button", { name: "Ask these together" }).click();
    await expect(win.getByRole("heading", { name: "Friday" })).toBeVisible();
    await expect(win.getByRole("list", { name: "Documents" }).getByRole("listitem")).toHaveCount(2);
    expect(await readdir(join(library, "collections"))).toHaveLength(1);

    // The same two, ticked at the library's top through the folder's box: the same collection, and no second one.
    await win.getByRole("button", { name: "Library" }).click();
    await expect(top()).toContainText("Friday");
    await win.getByRole("button", { name: "Library" }).click();
    await expect(top()).toHaveText("Library");
    await expect(win.getByRole("list", { name: "Collections" }).locator(".title")).toHaveText(["Friday"]);
    await win.getByRole("button", { name: "Select" }).click();
    // Only what can be ticked is listed.
    await expect(win.getByRole("list", { name: "Collections" })).toHaveCount(0);
    await win.getByRole("checkbox", { name: "Friday", exact: true }).check();
    await expect(tools).toContainText("2 chosen");
    // Its row opens it out where it stands.
    const itsRow = win.getByRole("button", { name: "Friday, 2 documents" });
    await itsRow.click();
    await expect(itsRow).toHaveAttribute("aria-expanded", "true");
    await expect(top()).toHaveText("Library");
    // While documents are ticked the rows begin alike too, after their boxes.
    at = await begins();
    expect([at.shelf, at.name]).toEqual([at.book, at.title]);
    await expect(win.getByRole("checkbox", { name: "Gates" })).toBeChecked();
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-selecting.png` });
    await tools.getByRole("button", { name: "Ask these together" }).click();
    await expect(win.getByRole("heading", { name: "Friday" })).toBeVisible();
    expect(await readdir(join(library, "collections"))).toHaveLength(1);
    await win.getByRole("button", { name: "Library" }).click();
    await expect(win.getByRole("list", { name: "Collections" }).locator(".title")).toHaveText(["Friday"]);
    await expect(win.getByRole("checkbox")).toHaveCount(0);

    // Taken out of its folder, a document is listed with the others. The folder stays when its last document is taken out, and says that it is empty.
    await win.getByRole("button", { name: "Friday, 2 documents" }).click();
    const out = async (title: string) => {
      await row(title).hover();
      await win.getByRole("button", { name: `Move ${title}` }).click();
      await win.getByRole("combobox", { name: "Folder" }).selectOption({ label: "Library" });
      await win.getByRole("button", { name: "Move", exact: true }).click();
    };
    await out("Gates");
    await expect(titles()).toHaveText(["Bridges"]);
    await out("Bridges");
    await expect(win.getByText("This folder is empty.")).toBeVisible();
    await expect(top()).toContainText("Friday");
    await win.getByRole("button", { name: "Library" }).click();
    await expect(win.getByRole("button", { name: "Friday, No documents" })).toBeVisible();
    await expect(titles()).toHaveText(TITLES);
    expect(await kept()).toMatchObject({ topics: [{ name: "Friday", hand: true }], docs: {} });
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-empty.png` });
    // Removed, it is gone, and the library is as it was before there were folders.
    await win.locator(".topics .row", { hasText: "Friday" }).hover();
    await win.getByRole("button", { name: "Remove the folder Friday" }).click();
    await expect(win.getByRole("group", { name: "Remove the folder Friday" })).toContainText("Remove the folder “Friday”? Its documents stay in the library.");
    await win.getByRole("button", { name: "Remove folder" }).click();
    await expect(win.getByRole("heading", { name: "Folders" })).toHaveCount(0);
    await expect(titles()).toHaveText(TITLES);
    expect((await kept()).topics).toEqual([]);
  } finally {
    await app.close();
  }
});
