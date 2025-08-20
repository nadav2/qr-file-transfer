const worker = new Worker("pyWorker.js", {type: "module"});

let stop = false;
let delay = 300;
let resolution = 102;
let ready = false;

const stopButton = document.getElementById("stop-btn");
const sendButton = document.getElementById("send-btn");
const fileInput = document.getElementById("file-input");
const qrCodeImg = document.getElementById("qr-code-img");
const qrCodeDiv = document.getElementById("qr-code");
const delayText = document.getElementById("delay-text");
const delayInput = document.getElementById("delay-input");
const resolutionInput = document.getElementById("resolution-input");
const resolutionText = document.getElementById("resolution-text");
const statusText = document.getElementById("status-text");

let currentBlocks = [];
let currentBlockIndex = 0;
let qr = null;

delayInput.value = delay;
resolutionInput.value = resolution;

delayInput.oninput = () => {
    delayText.innerText = delayInput.value.toString();
    delay = delayInput.value;
}

resolutionInput.oninput = () => {
    resolutionText.innerText = resolutionInput.value.toString();
    resolution = resolutionInput.value;
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function sendFileWrapper(event) {
    if (event) {
        event.preventDefault();
    }
    
    if (!ready) {
        alert("Pyodide is still loading. Please wait...");
        return false;
    }
    
    try {
        stopButton.disabled = false;
        sendButton.disabled = true;

        qrCodeDiv.style.display = "none";
        qrCodeImg.src = "../public/upload.gif";
        sendFile();
    } catch (e) {
        stopSending();
        alert(e);
    }

    return false;
}

// Make sendFileWrapper available globally
window.sendFileWrapper = sendFileWrapper;

function addPartToBuffer(text, arrayBuffer) {
    const fileNameArrayBuffer = new TextEncoder().encode(text);
    const fileNameWithPad = new Uint8Array(fileNameArrayBuffer.length + 2);
    fileNameWithPad.set(fileNameArrayBuffer);
    fileNameWithPad.set([64, 64], fileNameArrayBuffer.length);
    const arrayBufferWithFileName = new Uint8Array(fileNameWithPad.length + arrayBuffer.byteLength);

    arrayBufferWithFileName.set(fileNameWithPad);
    arrayBufferWithFileName.set(new Uint8Array(arrayBuffer), fileNameWithPad.length);
    return arrayBufferWithFileName;
}

async function displayQrCodes(blocks, fileName, fileSize) {
    qr = new QRCode(qrCodeDiv, {
        correctLevel: QRCode.CorrectLevel.M,
        width: 512,
        height: 512,
    });

    qrCodeDiv.style.display = "block";
    qrCodeImg.style.display = "none";

    currentBlockIndex = 0;
    const totalBlocks = blocks.length;

    const setStatus = (delay) => statusText.innerText = `
${fileName} - ${fileSize / 1024} KB
Block ${currentBlockIndex + 1}/${totalBlocks}
Ideal Transfer speed: ${(1000 / delay) * resolution} B/s`.trim();

    while (currentBlockIndex < blocks.length && !stop) {
        const block = blocks[currentBlockIndex];
        qr.makeCode(block);
        
        setStatus(delay);
        currentBlockIndex++;
        
        await sleep(delay);
    }

    // If we completed all blocks, stop
    if (currentBlockIndex >= blocks.length) {
        stopSending();
    }
}

async function sendFile() {
    try {
        stop = false;
        let file = {name: "no-name.txt", size: 0};

        const readFile = (file) => {
            return new Promise((resolve, reject) => {
                const fileReader = new FileReader();
                fileReader.readAsArrayBuffer(file);
                const fileName = file.name;
                fileReader.onload = () => {
                    resolve({
                        arrayBuffer: fileReader.result,
                        fileName: fileName
                    });
                }
                fileReader.onerror = () => {
                    reject(fileReader.error);
                }
            });
        }

        let finalArrayBuffer;
        
        if (fileInput.files.length === 1) {
            file = fileInput.files[0];
            const result = await readFile(file);
            finalArrayBuffer = result.arrayBuffer;
        } else {
            const zip = new JSZip();
            const files = [...fileInput.files];
            
            await Promise.all(
                files.map(async f => {
                    const result = await readFile(f);
                    return zip.file(f.name, result.arrayBuffer);
                })
            );
            
            const blob = await zip.generateAsync({type: "blob"});
            finalArrayBuffer = await blob.arrayBuffer();
            file = {
                name: `comb_${Math.floor(Date.now() / 1000)}.zip`,
                size: finalArrayBuffer.byteLength
            };
        }

        // Send file to worker for encoding
        worker.postMessage({
            type: "encode-file",
            content: finalArrayBuffer,
            params: {
                file_name: file.name,
                block_size: resolution,
                progress_id: "sender-progress"
            }
        }, [finalArrayBuffer]);

    } catch (e) {
        stopSending();
        alert(e);
    }
}

function stopSending() {
    stop = true;

    qrCodeDiv.style.display = "none";
    qrCodeDiv.innerHTML = "";
    qrCodeImg.style.display = "block";
    qrCodeImg.src = "../public/qr.png";

    stopButton.disabled = true;
    sendButton.disabled = false;

    statusText.innerText = "Choose File to start streaming...";
    currentBlocks = [];
    currentBlockIndex = 0;
    
    if (qr) {
        qr.clear();
        qr = null;
    }
}

// Make stopSending available globally
window.stopSending = stopSending;

// Handle worker messages
worker.onmessage = async (event) => {
    const dt = event.data;
    const {type} = dt;

    if (type === "ready") {
        ready = true;
        sendButton.disabled = false;
        return;
    }

    if (type === "progress") {
        // Handle progress updates if needed
        console.log("Encoding progress:", dt.chunk);
        return;
    }

    if (type === "result-encode") {
        currentBlocks = dt.blocks;
        await displayQrCodes(dt.blocks, dt.file_name, dt.total_blocks * resolution);
        return;
    }

    if (type === "error") {
        stopSending();
        alert(dt.message);
    }
};