/* Ask the file — model worker.
   The small model and tokenizer download once into the browser's cache, then
   answer only from the context the page supplies. Nothing is posted to a server. */

import { AutoTokenizer, AutoModelForCausalLM, TextStreamer, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/+esm';

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;

const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';
const MODEL_LABEL = 'SmolLM2 360M';

let tokenizer = null;
let model = null;
let loadedDevice = null;
let loadedDtype = null;
let busy = false;

function postProgress(payload) {
  if (!payload || payload.status !== 'progress' || !payload.file) return;
  self.postMessage({
    type: 'progress',
    file: payload.file,
    progress: Math.max(0, Math.min(100, Number(payload.progress) || 0)),
    loaded: Number(payload.loaded) || 0,
    total: Number(payload.total) || 0,
  });
}

async function hasWebGPU() {
  try {
    if (!('gpu' in navigator)) return false;
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch (_) {
    return false;
  }
}

async function load(device) {
  const dtype = device === 'webgpu' ? 'q4f16' : 'q4';
  self.postMessage({ type: 'phase', phase: 'tokenizer', device, dtype });
  tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID, { progress_callback: postProgress });
  self.postMessage({ type: 'phase', phase: 'model', device, dtype });
  model = await AutoModelForCausalLM.from_pretrained(MODEL_ID, {
    dtype,
    device,
    progress_callback: postProgress,
  });
  loadedDevice = device;
  loadedDtype = dtype;
}

async function init() {
  if (model && tokenizer) {
    self.postMessage({ type: 'ready', device: loadedDevice, dtype: loadedDtype, model: MODEL_LABEL });
    return;
  }
  const device = await hasWebGPU() ? 'webgpu' : 'wasm';
  try {
    await load(device);
  } catch (firstError) {
    // A WebGPU adapter can exist while a node still falls back. One retry on
    // the CPU build is honest: it is a different execution path, not a loop.
    if (device !== 'webgpu') throw firstError;
    tokenizer = null;
    model = null;
    self.postMessage({ type: 'phase', phase: 'fallback', device: 'wasm', dtype: 'q4' });
    await load('wasm');
  }
  self.postMessage({ type: 'ready', device: loadedDevice, dtype: loadedDtype, model: MODEL_LABEL });
}

async function generate(id, messages, maxNewTokens) {
  if (!model || !tokenizer) throw new Error('The model is not loaded yet.');
  const inputs = tokenizer.apply_chat_template(messages, {
    add_generation_prompt: true,
    return_dict: true,
  });
  let streamed = '';
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (text) => {
      if (!text) return;
      streamed += text;
      self.postMessage({ type: 'token', id, text });
    },
  });
  const output = await model.generate({
    ...inputs,
    max_new_tokens: maxNewTokens || 170,
    do_sample: false,
    repetition_penalty: 1.06,
    streamer,
  });
  if (!streamed) {
    const sequences = output && (output.sequences || output);
    if (sequences && tokenizer) {
      const decoded = tokenizer.batch_decode(sequences, { skip_special_tokens: true })[0] || '';
      const prompt = tokenizer.decode(inputs.input_ids[0], { skip_special_tokens: true }) || '';
      streamed = prompt && decoded.startsWith(prompt) ? decoded.slice(prompt.length) : decoded;
    }
  }
  self.postMessage({ type: 'done', id, text: streamed.trim() });
}

self.onmessage = async (event) => {
  const message = event.data || {};
  if (message.type === 'init') {
    try {
      await init();
    } catch (error) {
      self.postMessage({ type: 'error', error: String((error && error.message) || error) });
    }
    return;
  }
  if (message.type === 'ask') {
    if (busy) {
      self.postMessage({ type: 'error', id: message.id, error: 'The model is still reading the last question.' });
      return;
    }
    busy = true;
    try {
      self.postMessage({ type: 'start', id: message.id });
      await generate(message.id, message.messages || [], message.max_new_tokens);
    } catch (error) {
      self.postMessage({ type: 'error', id: message.id, error: String((error && error.message) || error) });
    } finally {
      busy = false;
    }
  }
};

self.postMessage({ type: 'boot', model: MODEL_LABEL });
