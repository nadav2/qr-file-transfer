import {loadPyodide} from "https://cdn.jsdelivr.net/pyodide/v0.25.1/full/pyodide.mjs";

function postFromPy(value) {
    self.postMessage(JSON.parse(value));
}

async function importLocalFile(pyodide, name) {
    const response = await fetch(`py_module/${name}.py`);
    const code = await response.text();
    pyodide.FS.writeFile(`${name}.py`, code);
}

async function initPyodide() {
    const pyodide = await loadPyodide();

    await pyodide.loadPackage(["micropip"]);
    
    // Install numpy for our custom LT implementation
    await pyodide.runPythonAsync(`
import micropip
await micropip.install("numpy")
    `);

    await importLocalFile(pyodide, "lt_encode")
    await importLocalFile(pyodide, "fountain_codes")

    pyodide.globals.set("post_message", postFromPy);

    console.log(`Pyodide version: ${pyodide.version}`);
    return pyodide
}

const pyodide = await initPyodide();

async function encodeFileAction(params, content) {
    const encodeCode = `
from lt_encode import encode_file_for_qr, post_progress_message
import json

def progress_callback(data):
    post_progress_message(data, "${params.progress_id}")

# Convert the file data from JavaScript
file_data_bytes = bytes(file_data)

blocks = encode_file_for_qr("${params.file_name}", file_data_bytes, ${params.block_size}, progress_callback)

result = {
    "blocks": blocks,
    "file_name": "${params.file_name}",
    "total_blocks": len(blocks)
}

json.dumps(result)
    `;

    // Convert ArrayBuffer to Python-compatible format
    const uint8Array = new Uint8Array(content);
    const pythonArray = Array.from(uint8Array);
    pyodide.globals.set("file_data", pythonArray);
    
    const pyResult = await pyodide.runPythonAsync(encodeCode);
    const jsResult = JSON.parse(pyResult);

    self.postMessage({
        type: "result-encode",
        blocks: jsResult.blocks,
        file_name: jsResult.file_name,
        total_blocks: jsResult.total_blocks
    });
}

async function onWorkerMessage(event) {
    const dt = event.data;
    const {type, content, params} = dt;

    if (type === "encode-file") {
        await encodeFileAction(params, content);
    }
}

self.onmessage = async (event) => {
    try {
        await onWorkerMessage(event);
    } catch (error) {
        console.error(error);
        self.postMessage({type: "error", message: error?.message, from: event.data.type});
    }
};

self.postMessage({type: "ready"});