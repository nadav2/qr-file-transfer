const worker = new Worker("pyWorker.js", {type: "module"});

const videoElem = document.getElementById('qr-video');
const progressElem = document.getElementById('progress');
const qrDataText = document.getElementById('status');
const cancelBtn = document.getElementById('cancel');
const speedInfo = document.getElementById('speed-info');

let ready = false;
let readsLog = new Map();

function downloadFile(data, fileName) {
    alert(`File received ${fileName}`);
    const blob = new Blob([data], {type: "application/octet-stream"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function sendQrData(text) {
    if (!ready) {
        console.log("Worker not ready yet");
        return;
    }

    readsLog.set(text, new Date());
    const getLogsInLastSecond = () => {
        const now = new Date();
        const lastSecond = new Date(now.getTime() - 1000);
        return Array.from(readsLog.entries()).filter(([_, date]) => date > lastSecond);
    }
    const lastSecondLog = getLogsInLastSecond();
    readsLog = new Map(lastSecondLog);

    const speed = lastSecondLog.length * text.length * 0.7;
    const speedRound = Math.round(speed * 100) / 100;
    speedInfo.innerText = `${speedRound} bytes/sec\n${lastSecondLog.length} reads/sec`;

    // Send QR data to worker for processing
    worker.postMessage({
        type: "process-qr",
        params: {
            qr_data: text,
            progress_id: "reader-progress"
        }
    });

    qrDataText.innerText = new Date().toISOString();
}

function startDecoder() {
    if (!ready) {
        console.log("Worker not ready yet");
        return;
    }

    worker.postMessage({
        type: "init-decoder",
        params: {
            progress_id: "reader-progress"
        }
    });
}

function startQrReader() {
    const qrScanner = new window.QrScanner(
        videoElem,
        (result) => sendQrData(result.data),
        {
            highlightScanRegion: true,
            highlightCodeOutline: true,
            maxScansPerSecond: 30,
            calculateScanRegion: (v) => {
                const pSize = 0.85;
                return {
                    x: v.videoWidth * (1 - pSize) / 2,
                    y: v.videoHeight * (1 - pSize) / 2,
                    width: v.videoWidth * pSize,
                    height: v.videoHeight * pSize
                }
            },
        }
    );
    qrScanner.start();
}

function restartRecording() {
    qrDataText.innerText = "Waiting for QR codes...";
    progressElem.innerText = "0%";
    progressElem.value = 0;
    cancelBtn.disabled = true;
    speedInfo.innerText = "";
    readsLog.clear();
    
    // Reset decoder
    worker.postMessage({
        type: "reset-decoder"
    });
}

// Make restartRecording available globally
window.restartRecording = restartRecording;

// Handle worker messages
worker.onmessage = async (event) => {
    const dt = event.data;
    const {type} = dt;

    if (type === "ready") {
        ready = true;
        startDecoder();
        return;
    }

    if (type === "decoder-ready") {
        cancelBtn.disabled = false;
        return;
    }

    if (type === "decoder-reset") {
        cancelBtn.disabled = false;
        return;
    }

    if (type === "progress") {
        // Handle progress updates from Python
        console.log("Decoder progress:", dt.chunk);
        return;
    }

    if (type === "progress-update") {
        const progressVal = dt.progress * 100;
        progressElem.innerText = `${progressVal.toFixed(1)}%`;
        progressElem.value = progressVal;
        return;
    }

    if (type === "file-complete") {
        downloadFile(dt.file_data, dt.file_name);
        restartRecording();
        return;
    }

    if (type === "error") {
        alert(dt.message);
        restartRecording();
    }
};

// Start QR reader when page loads
startQrReader();