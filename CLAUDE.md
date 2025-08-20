# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

QR File Transfer is a multi-modal file transfer system that allows transferring files through QR codes using fountain coding (LT codes). The project supports both standalone Python applications and a web-based interface.

## Architecture

### Core Components

- **Python Backend**: Fountain coding implementation using `lt-code` library for reliable data transmission
  - `qr_file_sender.py`: Encodes files into QR code streams using OpenCV display
  - `qr_file_reciver.py`: Decodes QR codes from camera input using OpenCV
  - `server.py`: FastAPI server with WebSocket endpoints for web interface

- **Web Frontend** (`gui/`): Three main interfaces
  - `/sender`: Real-time QR code generation for file streaming (now works offline with Pyodide)
  - `/reader`: Camera-based QR code scanning and file reconstruction (now works offline with Pyodide)
  - `/chunker`: File chunking/merging utility (supports XLSX/JSON formats, offline with Pyodide)

### Key Technologies

- **Fountain Coding**: Uses `lt-code` library for erasure coding, allowing reliable file transmission even with missed QR codes
- **QR Code Generation**: `qrcode[pil]` for Python, `qrcodejs` for web
- **Computer Vision**: OpenCV for camera capture and QR detection
- **Web Stack**: FastAPI + WebSockets + vanilla JavaScript with Pyodide for offline chunking

## Development Commands

### Python Environment
```bash
# Install dependencies
pip install -r requirements.txt

# Run standalone QR sender
python qr_file_sender.py [file_path]

# Run standalone QR receiver  
python qr_file_reciver.py

# Start web server (serves GUI on port 8000)
python server.py
```

### Web Interface
The server automatically serves static files from `gui/` directory:
- Root redirects to `/chunker`
- No build process required - uses vanilla HTML/CSS/JS
- **Full offline operation**: All three interfaces now use Pyodide with web workers
  - Sender page: Offline LT encoding with QR code generation
  - Reader page: Offline LT decoding from camera QR codes
  - Chunker page: File splitting/merging utility

## File Protocol

Files are encoded with a metadata prefix: `filename@@file_data`, allowing the receiver to reconstruct the original filename. The fountain coding ensures redundancy - receivers don't need to capture every QR code to reconstruct the file.

## Development Notes

- **Offline Operation**: All web interfaces now work without the FastAPI server using Pyodide
  - Python LT encoding/decoding runs in web workers for better performance
  - Simplified LT implementation (can be enhanced with actual lt-code library later)
- QR code resolution and timing are configurable in the web interface  
- Camera permissions are required for the reader interface
- Each interface has its own `pyWorker.js` and `pyIndex.js` for Pyodide integration
- Legacy server-based versions available in `index.js` files