// Runs in a process of its own, so loading the model and recognising speech never hold up the app.
import { LogitsProcessor, LogitsProcessorList, Tensor, env, pipeline } from "@huggingface/transformers";
import { Turns } from "../core/speech/turns";
import { WINDOW } from "../shared/speech";
import { decoderStart, hearOnce, mostTokens, pickLanguage, promptFor, recogniseLong, stripPrompt, type Hearer, type StartTokens } from "../core/speech/whisper";

const [root, model, scriptsJson] = process.argv.slice(2) as [string, string, string];
const scripts = JSON.parse(scriptsJson || "{}") as Record<string, string>;

// The model is read from the folder the app downloaded and checked it into, and from nowhere else.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = root;

/** As much of the library's speech pipeline as is used here. */
interface Whisper {
  (samples: Float32Array, options: Record<string, unknown>): Promise<{ text: string } | { text: string }[]>;
  processor: (samples: Float32Array) => Promise<{ input_features: unknown }>;
  tokenizer: { encode(text: string, options: { add_special_tokens: boolean }): number[]; decode(ids: number[]): string };
  model: Hearer & {
    generate(options: Record<string, unknown>): Promise<unknown>;
    generation_config: { decoder_start_token_id: number; no_timestamps_token_id: number; eos_token_id: number; lang_to_id: Record<string, number>; task_to_id: { transcribe: number } };
  };
}

/**
 * Ends what the model is writing once `hurry.now` is set: of all it could write next, only the end is left to it.
 * (The library has stopping criteria for this, and its Whisper takes them and does not use them, as of 4.3.2.)
 */
class Ending extends LogitsProcessor {
  constructor(
    private readonly hurry: { now: boolean },
    private readonly end: number,
  ) {
    super();
  }

  override _call(_written: bigint[][], scores: Tensor): Tensor {
    if (!this.hurry.now) return scores;
    const data = scores.data as Float32Array;
    const vocabulary = scores.dims.at(-1)!;
    data.fill(-Infinity);
    for (let at = this.end; at < data.length; at += vocabulary) data[at] = 0;
    return scores;
  }
}

/** Takes down the model's scores for what it could write first. */
class First extends LogitsProcessor {
  scores: Float32Array | null = null;

  override _call(_written: bigint[][], scores: Tensor): Tensor {
    this.scores ??= Float32Array.from((scores.data as Float32Array).subarray(0, scores.dims.at(-1)!));
    return scores;
  }
}

/** The most of a prompt the model is given: it can take in 448 pieces of words, its own answer among them. */
const LONGEST_PROMPT = 200;
let loading: Promise<Whisper> | null = null;
const load = () =>
  (loading ??= (pipeline("automatic-speech-recognition", model, { dtype: "q8" }) as unknown as Promise<Whisper>).then((whisper) => {
    hearOnce(whisper.model);
    return whisper;
  }));

/** Told to hurry, it ends at the word it is at, and what it had made out is not given: nobody is waiting for it. */
async function recognise(samples: Float32Array, words: readonly string[], hurry: { now: boolean }): Promise<string> {
  const whisper = await load();
  const config = whisper.model.generation_config;
  const ids = (text: string) => whisper.tokenizer.encode(text, { add_special_tokens: false });
  const tokens: StartTokens = { start: config.decoder_start_token_id, previous: ids("<|startofprev|>")[0]!, transcribe: config.task_to_id.transcribe, noTimestamps: config.no_timestamps_token_id };

  // Which language: the model's scores for the token that follows the start, over the first of the recording in which something is said.
  // It is asked to write that one token, so that the sound it hears for this is the sound it then writes the words of, heard once.
  let spoken: string | undefined;
  const languageOf = async (piece: Float32Array): Promise<string> => {
    const { input_features } = await whisper.processor(piece.subarray(0, WINDOW));
    const first = new First();
    const logits_processor = new LogitsProcessorList();
    logits_processor.push(first);
    await whisper.model.generate({ inputs: input_features, decoder_input_ids: [tokens.start], max_new_tokens: 1, logits_processor });
    if (!first.scores) throw new Error("The app's speech recognition has no scores to tell the language by.");
    return pickLanguage(first.scores, config.lang_to_id);
  };

  // A piece is never longer than the model hears at once, so the library, which loses what was said when it cuts a recording up itself, has nothing to cut.
  const hear = async (piece: Float32Array, told: readonly string[]): Promise<string> => {
    if (hurry.now) return "";
    const language = (spoken ??= await languageOf(piece));
    if (hurry.now) return "";
    const encoded = (some: readonly string[]) => ids(` ${promptFor(language, scripts, some) ?? ""}`);
    while (told.length > 0 && encoded(told).length > LONGEST_PROMPT) told = told.slice(0, -1);
    const prompt = promptFor(language, scripts, told) ? encoded(told) : [];
    // The library adds processors of its own to the list it is given, so it is given a new one each time.
    const logits_processor = new LogitsProcessorList();
    logits_processor.push(new Ending(hurry, config.eos_token_id));
    const heard = await whisper(piece, { max_new_tokens: mostTokens(piece.length), decoder_input_ids: decoderStart(tokens, config.lang_to_id[language]!, prompt), logits_processor });
    if (hurry.now) return "";
    // The prompt comes back as the library writes it, which need not be, to the letter, as it was given.
    return stripPrompt((Array.isArray(heard) ? heard : [heard]).map((h) => h.text).join(" "), prompt.length ? whisper.tokenizer.decode(prompt).trim() : null);
  };
  return recogniseLong(samples, hear, words);
}

const turns = new Turns();
process.parentPort.on("message", ({ data }: { data: { id: number; samples: Float32Array; words: string[]; sofar?: boolean } }) => {
  const hurry = { now: false };
  turns.take({
    sofar: data.sofar === true,
    hurry: () => void (hurry.now = true),
    run: () =>
      recognise(data.samples, data.words, hurry).then(
        (text) => process.parentPort.postMessage({ id: data.id, text }),
        (e: unknown) => {
          loading = null;
          process.parentPort.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) });
        },
      ),
  });
});
