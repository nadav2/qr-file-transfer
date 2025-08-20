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

    await importLocalFile(pyodide, "lt_decode")
    await importLocalFile(pyodide, "fountain_codes")

    pyodide.globals.set("post_message", postFromPy);

    console.log(`Pyodide version: ${pyodide.version}`);
    return pyodide
}

const pyodide = await initPyodide();

// Global decoder instance
let decoder = null;
let processQrData = null;

async function initDecoder(params) {
    const initCode = `
from lt_decode import decode_qr_stream, post_progress_message
import json

def progress_callback(data):
    post_progress_message(data, "${params.progress_id}")

decoder, process_qr_data = decode_qr_stream(progress_callback)

# Return decoder info
json.dumps({"initialized": True})
    `;

    const pyResult = await pyodide.runPythonAsync(initCode);
    
    // Store decoder in Python global scope
    decoder = pyodide.globals.get("decoder");
    processQrData = pyodide.globals.get("process_qr_data");
    
    self.postMessage({
        type: "decoder-ready"
    });
}

async function processQrDataAction(params) {
    const processCode = `
# Process the QR data
done = process_qr_data(qr_data_str)

result = {
    "done": done,
    "progress": decoder.get_progress()
}

if done:
    file_name, file_data = decoder.get_file_data()
    result["file_name"] = file_name
    result["file_data"] = list(file_data) if file_data else None

json.dumps(result)
    `;

    // Pass QR data as a Python variable to avoid string escaping issues
    pyodide.globals.set("qr_data_str", params.qr_data);
    
    const pyResult = await pyodide.runPythonAsync(processCode);
    const jsResult = JSON.parse(pyResult);
    
    if (jsResult.done && jsResult.file_data) {
        // Convert file data back to Uint8Array
        const fileData = new Uint8Array(jsResult.file_data);
        
        self.postMessage({
            type: "file-complete",
            file_name: jsResult.file_name,
            file_data: fileData.buffer
        }, [fileData.buffer]);
    } else {
        self.postMessage({
            type: "progress-update",
            progress: jsResult.progress,
            done: jsResult.done
        });
    }
}

async function resetDecoder() {
    const resetCode = `
from lt_decode import decode_qr_stream, post_progress_message
import json

def progress_callback(data):
    post_progress_message(data, "reader-progress")

decoder, process_qr_data = decode_qr_stream(progress_callback)
json.dumps({"reset": True})
    `;

    await pyodide.runPythonAsync(resetCode);
    decoder = pyodide.globals.get("decoder");
    processQrData = pyodide.globals.get("process_qr_data");
    
    self.postMessage({
        type: "decoder-reset"
    });
}

async function onWorkerMessage(event) {
    const dt = event.data;
    const {type, params} = dt;

    if (type === "init-decoder") {
        await initDecoder(params);
    } else if (type === "process-qr") {
        await processQrDataAction(params);
    } else if (type === "reset-decoder") {
        await resetDecoder();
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