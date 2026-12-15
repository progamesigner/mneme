import { readBatch, type WorkerRequest } from "./read-batch";

// Worker-only API; the DOM lib that this package compiles with does not declare it.
declare const FileReaderSync: new () => {
  readAsArrayBuffer(blob: Blob): ArrayBuffer;
};

addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const reader = new FileReaderSync();
  readBatch(
    event.data,
    (file, start, end) =>
      new Uint8Array(reader.readAsArrayBuffer(file.slice(start, end))),
    (message) => postMessage(message),
  );
});
