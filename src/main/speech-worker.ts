// Runs in a process of its own, so loading the model and recognising speech never hold up the app.
import { Tensor, env, pipeline } from "@huggingface/transformers";
import { decoderStart, mostTokens, pickLanguage, promptFor, recogniseWith, stripPrompt, type StartTokens } from "../core/speech/whisper";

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
  model: {
    (inputs: Record<string, unknown>): Promise<{ logits: { data: Float32Array; dims: number[] } }>;
    generation_config: { decoder_start_token_id: number; no_timestamps_token_id: number; lang_to_id: Record<string, number>; task_to_id: { transcribe: number } };
  };
}

/** The most of a prompt the model is given: it can take in 448 pieces of words, its own answer among them. */
const LONGEST_PROMPT = 200;
const WINDOW = 30 * 16_000; // Whisper hears thirty seconds at a time
let loading: Promise<Whisper> | null = null;
const load = () => (loading ??= pipeline("automatic-speech-recognition", model, { dtype: "q8" }) as unknown as Promise<Whisper>);

async function recognise(samples: Float32Array, words: readonly string[]): Promise<string> {
  const whisper = await load();
  const config = whisper.model.generation_config;
  const ids = (text: string) => whisper.tokenizer.encode(text, { add_special_tokens: false });
  const tokens: StartTokens = { start: config.decoder_start_token_id, previous: ids("<|startofprev|>")[0]!, transcribe: config.task_to_id.transcribe, noTimestamps: config.no_timestamps_token_id };

  // Which language: the model's scores for the token that follows the start, over the first thirty seconds.
  const { input_features } = await whisper.processor(samples.subarray(0, WINDOW));
  const { logits } = await whisper.model({ input_features, decoder_input_ids: new Tensor("int64", [BigInt(tokens.start)], [1, 1]) });
  const vocabulary = logits.dims.at(-1)!;
  const language = pickLanguage(logits.data.subarray(logits.data.length - vocabulary), config.lang_to_id);

  const hear = async (told: readonly string[]): Promise<string> => {
    const encoded = (some: readonly string[]) => ids(` ${promptFor(language, scripts, some) ?? ""}`);
    while (told.length > 0 && encoded(told).length > LONGEST_PROMPT) told = told.slice(0, -1);
    const prompt = promptFor(language, scripts, told) ? encoded(told) : [];
    const heard = await whisper(samples, { chunk_length_s: 30, stride_length_s: 5, max_new_tokens: mostTokens(samples.length), decoder_input_ids: decoderStart(tokens, config.lang_to_id[language]!, prompt) });
    // The prompt comes back as the library writes it, which need not be, to the letter, as it was given.
    return stripPrompt((Array.isArray(heard) ? heard : [heard]).map((h) => h.text).join(" "), prompt.length ? whisper.tokenizer.decode(prompt).trim() : null);
  };
  return recogniseWith(hear, words);
}

process.parentPort.on("message", ({ data }: { data: { id: number; samples: Float32Array; words: string[] } }) => {
  recognise(data.samples, data.words).then(
    (text) => process.parentPort.postMessage({ id: data.id, text }),
    (e: unknown) => {
      loading = null;
      process.parentPort.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) });
    },
  );
});
