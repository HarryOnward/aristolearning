// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { stubApp } from "./helpers/app-stub";

// A real recording needs a microphone; here it yields one second of silence.
const recording = { stop: vi.fn(async () => new Float32Array(16000)), cancel: vi.fn() };
const startRecording = vi.fn(async () => recording);
vi.mock("../../src/renderer/src/recorder", () => ({ startRecording: () => startRecording() }));
const { Reading } = await import("../../src/renderer/src/reading");
const { VoiceInput } = await import("../../src/renderer/src/VoiceInput");
const { micRefused } = await import("../../src/renderer/src/microphone");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  startRecording.mockImplementation(async () => recording);
});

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
    app.speech.status.mockResolvedValue({ ready: false, model: { name: "Whisper small", bytes: 251_846_613, source: "huggingface.co" } });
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

  it("leaves things as they were when the reader does not want the model now", async () => {
    const { app } = show();
    app.speech.status.mockResolvedValue({ ready: false, model: { name: "Whisper small", bytes: 251_846_613, source: "huggingface.co" } });
    await userEvent.click(mic());
    await userEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/speech model/)).toBeNull();
    expect(app.speech.download).not.toHaveBeenCalled();
  });

  it("says why when the download fails, and offers it again", async () => {
    const { app, onError } = show();
    app.speech.status.mockResolvedValue({ ready: false, model: { name: "Whisper small", bytes: 251_846_613, source: "huggingface.co" } });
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
