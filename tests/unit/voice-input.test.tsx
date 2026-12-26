// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { speak as useLanguage } from "../../src/shared/i18n";
import { stubApp } from "./helpers/app-stub";

// A real recording needs a microphone; here it yields one second of silence.
const recording = { stop: vi.fn(async () => new Float32Array(16000)), cancel: vi.fn() };
const startRecording = vi.fn(async (_hear?: (chunk: Float32Array) => void) => recording);
vi.mock("../../src/renderer/src/recorder", () => ({ startRecording: (hear?: (chunk: Float32Array) => void) => startRecording(hear) }));
const { Reading } = await import("../../src/renderer/src/reading");
const { VoiceInput } = await import("../../src/renderer/src/VoiceInput");
const { micRefused } = await import("../../src/renderer/src/microphone");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  startRecording.mockImplementation(async () => recording);
});
/** Two seconds of someone speaking, as the microphone hands it on. */
const speak = () => act(() => Array.from({ length: 40 }, () => new Float32Array(800).fill(0.3)).forEach((chunk) => startRecording.mock.lastCall![0]!(chunk)));

function show() {
  const stub = stubApp();
  const onText = vi.fn();
  const onError = vi.fn();
  render(<VoiceInput disabled={false} onText={onText} onError={onError} />);
  return { ...stub, onText, onError };
}
const mic = () => screen.getByRole("button", { name: "Voice input" });
const lastError = (onError: ReturnType<typeof vi.fn>) => onError.mock.calls.at(-1)?.[0];

describe("voice input", () => {
  it("records until the reader says done, then hands over what was said", async () => {
    const { app, onText } = show();
    await userEvent.click(mic());
    expect(app.speech.allowMicrophone).toHaveBeenCalledOnce();
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    expect(app.speech.transcribe).toHaveBeenCalledWith(new Float32Array(16000));
    expect(onText).toHaveBeenCalledWith("What does this mean?");
    expect(mic()).toBeTruthy();
  });

  it("begins one recording when the microphone is pressed twice before it has opened", async () => {
    const { app, onText } = show();
    const opening: Array<(opened: typeof recording) => void> = [];
    startRecording.mockImplementation(() => new Promise<typeof recording>((open) => opening.push(open)));
    await userEvent.click(mic());
    await userEvent.click(mic());
    await waitFor(() => expect(opening.length).toBeGreaterThan(0));
    // A second one, had it begun, has had the time to come as far.
    await act(() => new Promise<void>((done) => setTimeout(done, 20)));
    await act(async () => opening.forEach((open) => open(recording)));
    expect(startRecording).toHaveBeenCalledOnce();
    expect(app.speech.allowMicrophone).toHaveBeenCalledOnce();
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    expect(onText).toHaveBeenCalledExactlyOnceWith("What does this mean?");
    // The next one begins as any does.
    startRecording.mockImplementation(async () => recording);
    await userEvent.click(mic());
    await screen.findByRole("button", { name: "Finish recording" });
    expect(startRecording).toHaveBeenCalledTimes(2);
  });

  it("says which document is being read, so that its words are known", async () => {
    const { app } = stubApp();
    render(
      <Reading.Provider value={{ id: "doc-1" }}>
        <VoiceInput disabled={false} onText={vi.fn()} onError={vi.fn()} />
      </Reading.Provider>,
    );
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    expect(app.speech.transcribe).toHaveBeenCalledWith(new Float32Array(16000), { id: "doc-1" });
  });

  it("passes on what has been made out while the reader is still speaking, and that they are", async () => {
    const { app } = stubApp();
    app.speech.transcribe.mockImplementation(async (_samples, _about, sofar) => (sofar ? "What does" : "What does this mean?"));
    const [onHearing, onText] = [vi.fn(), vi.fn()];
    render(
      <Reading.Provider value={{ id: "doc-1" }}>
        <VoiceInput disabled={false} said={() => "Cas9"} onHearing={onHearing} onText={onText} onError={vi.fn()} />
      </Reading.Provider>,
    );
    await userEvent.click(mic());
    await screen.findByRole("button", { name: "Finish recording" });
    expect(onHearing.mock.calls).toEqual([[""]]);
    speak();
    await waitFor(() => expect(onHearing).toHaveBeenLastCalledWith("What does"));
    expect(app.speech.transcribe).toHaveBeenLastCalledWith(expect.any(Float32Array), { id: "doc-1", said: "Cas9" }, true);

    await userEvent.click(screen.getByRole("button", { name: "Finish recording" }));
    await waitFor(() => expect(onText).toHaveBeenCalledWith("What does this mean?"));
    expect(app.speech.transcribe).toHaveBeenLastCalledWith(new Float32Array(16000), { id: "doc-1", said: "Cas9" });
    expect(onHearing).toHaveBeenLastCalledWith(null);
    // The words are final before the field is told so.
    expect(onHearing.mock.invocationCallOrder.at(-1)!).toBeLessThan(onText.mock.invocationCallOrder[0]!);
  });

  it("says the reader is no longer speaking when the recording is thrown away, or the button is taken away under them", async () => {
    stubApp();
    const onHearing = vi.fn();
    const view = render(<VoiceInput disabled={false} onHearing={onHearing} onText={vi.fn()} onError={vi.fn()} />);
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(onHearing.mock.calls).toEqual([[""], [null]]);
    await userEvent.click(mic());
    await screen.findByRole("button", { name: "Finish recording" });
    view.unmount();
    expect(onHearing.mock.calls).toEqual([[""], [null], [""], [null]]);
  });

  it("makes nothing out while the reader speaks where recognition does not keep up with them, and hands the words over at the end as ever", async () => {
    const { app } = stubApp();
    app.speech.status.mockResolvedValue({ ready: true, keepsUp: false, model: { name: "Whisper large-v3-turbo", bytes: 1_087_527_940, source: "huggingface.co" } });
    const [onHearing, onText] = [vi.fn(), vi.fn()];
    render(<VoiceInput disabled={false} onHearing={onHearing} onText={onText} onError={vi.fn()} />);
    await userEvent.click(mic());
    await screen.findByRole("button", { name: "Finish recording" });
    expect(startRecording).toHaveBeenLastCalledWith(undefined);
    await userEvent.click(screen.getByRole("button", { name: "Finish recording" }));
    await waitFor(() => expect(onText).toHaveBeenCalledWith("What does this mean?"));
    expect(app.speech.transcribe).toHaveBeenCalledTimes(1);
    expect(onHearing).not.toHaveBeenCalled();
  });

  it("asks for nothing until the reader is done where what is being said is not shown", async () => {
    const { app, onText } = show();
    await userEvent.click(mic());
    await screen.findByRole("button", { name: "Finish recording" });
    expect(startRecording).toHaveBeenLastCalledWith(undefined);
    expect(app.speech.transcribe).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Finish recording" }));
    await waitFor(() => expect(onText).toHaveBeenCalledWith("What does this mean?"));
    expect(app.speech.transcribe).toHaveBeenCalledTimes(1);
  });

  it("says what was asked and answered where it stands, as it is when the reader has done speaking", async () => {
    const { app } = stubApp();
    let said = "";
    render(
      <Reading.Provider value={{ id: "doc-1" }}>
        <VoiceInput disabled={false} said={() => said} onText={vi.fn()} onError={vi.fn()} />
      </Reading.Provider>,
    );
    await userEvent.click(mic());
    said = "Cas9 looks for a motif.";
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    expect(app.speech.transcribe).toHaveBeenCalledWith(new Float32Array(16000), { id: "doc-1", said: "Cas9 looks for a motif." });
  });

  it("says it is working while the speech is turned into text", async () => {
    const { app } = show();
    let finish!: (text: string) => void;
    app.speech.transcribe.mockReturnValue(new Promise((r) => (finish = r)));
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    expect((await screen.findByRole("button", { name: "Transcribing…" })).hasAttribute("disabled")).toBe(true);
    await act(async () => finish("Done."));
    expect(mic()).toBeTruthy();
  });

  it("throws a cancelled recording away", async () => {
    const { app, onText } = show();
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(recording.cancel).toHaveBeenCalledOnce();
    expect(app.speech.transcribe).not.toHaveBeenCalled();
    expect(onText).not.toHaveBeenCalled();
    expect(mic()).toBeTruthy();
  });

  it("offers the speech model, with its size and source, and downloads nothing until asked", async () => {
    const { app, pushDownload } = show();
    app.speech.status.mockResolvedValue({ ready: false, keepsUp: true, model: { name: "Whisper small", bytes: 251_846_613, source: "huggingface.co" } });
    let finish!: () => void;
    app.speech.download.mockReturnValue(new Promise((r) => (finish = r)));

    await userEvent.click(mic());
    expect(await screen.findByText("Voice input needs a speech model (Whisper small, 252 MB), downloaded once from huggingface.co. Your voice stays on this computer.")).toBeTruthy();
    expect(app.speech.download).not.toHaveBeenCalled();
    expect(startRecording).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Download" }));
    act(() => pushDownload({ received: 93_183_247, total: 251_846_613 }));
    expect(await screen.findByText("Downloading the speech model… 37%")).toBeTruthy();
    await act(async () => finish());
    expect(screen.queryByText(/speech model/)).toBeNull();
    expect(startRecording).not.toHaveBeenCalled();
  });

  it("gives the size of a model of a gigabyte or more in gigabytes, written as the reader's language writes numbers", async () => {
    const { app } = show();
    app.speech.status.mockResolvedValue({ ready: false, keepsUp: false, model: { name: "Whisper large-v3-turbo", bytes: 1_087_527_940, source: "huggingface.co" } });
    await userEvent.click(mic());
    expect(await screen.findByText("Voice input needs a speech model (Whisper large-v3-turbo, 1.1 GB), downloaded once from huggingface.co. Your voice stays on this computer.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    useLanguage("de");
    try {
      await userEvent.click(screen.getByRole("button"));
      expect(await screen.findByText(/\(Whisper large-v3-turbo, 1,1 GB\)/)).toBeTruthy();
    } finally {
      useLanguage("en");
    }
  });

  it("leaves things as they were when the reader does not want the model now", async () => {
    const { app } = show();
    app.speech.status.mockResolvedValue({ ready: false, keepsUp: true, model: { name: "Whisper small", bytes: 251_846_613, source: "huggingface.co" } });
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/speech model/)).toBeNull();
    expect(app.speech.download).not.toHaveBeenCalled();
  });

  it("says why when the download fails, and offers it again", async () => {
    const { app, onError } = show();
    app.speech.status.mockResolvedValue({ ready: false, keepsUp: true, model: { name: "Whisper small", bytes: 251_846_613, source: "huggingface.co" } });
    app.speech.download.mockRejectedValue(new Error("The speech model could not be downloaded: net::ERR_INTERNET_DISCONNECTED"));
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Download" }));
    expect(await screen.findByRole("button", { name: "Download" })).toBeTruthy();
    expect(lastError(onError)).toBe("The speech model could not be downloaded: net::ERR_INTERNET_DISCONNECTED");
  });

  it("says how to allow the microphone when the system refuses it", async () => {
    const { app, onError } = show();
    app.speech.allowMicrophone.mockResolvedValue(false);
    await userEvent.click(mic());
    expect(lastError(onError)).toBe("The microphone is not allowed for this app. Allow it in System Settings, under Privacy & Security, Microphone.");
    expect(micRefused(true)).toBe("The microphone is not allowed for this app. Allow it in Settings, under Privacy & security, Microphone, with “Let desktop apps access your microphone” on.");
    expect(startRecording).not.toHaveBeenCalled();
  });

  it("passes on what went wrong with the microphone or the recognition", async () => {
    const { app, onError, onText } = show();
    startRecording.mockRejectedValueOnce(new Error("No microphone was found."));
    await userEvent.click(mic());
    expect(lastError(onError)).toBe("No microphone was found.");

    app.speech.transcribe.mockRejectedValue(new Error("No speech was heard."));
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    expect(lastError(onError)).toBe("No speech was heard.");
    expect(onText).not.toHaveBeenCalled();
    expect(mic()).toBeTruthy();
  });
});
